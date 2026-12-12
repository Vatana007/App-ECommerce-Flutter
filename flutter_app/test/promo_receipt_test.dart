import 'dart:convert';
import 'dart:typed_data';
import 'package:dio/dio.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:flutter_app/core/network/dio_client.dart';
import 'package:flutter_app/features/cart/presentation/providers/cart_provider.dart';
import 'package:flutter_app/features/catalog/domain/entities/product.dart';
import 'package:flutter_app/features/checkout/presentation/providers/checkout_provider.dart';
import 'package:flutter_app/features/checkout/presentation/screens/order_success_screen.dart';
import 'package:flutter_app/features/orders/domain/entities/order_entity.dart';
import 'package:flutter_app/features/orders/presentation/providers/orders_provider.dart';

class _TestOrdersNotifier extends OrdersNotifier {
  final List<OrderEntity> seed;
  _TestOrdersNotifier(this.seed);

  @override
  List<OrderEntity> build() => seed;
}

class _FakePromoAdapter implements HttpClientAdapter {
  @override
  void close({bool force = false}) {}

  @override
  Future<ResponseBody> fetch(
    RequestOptions options,
    Stream<Uint8List>? requestStream,
    Future<void>? cancelFuture,
  ) async {
    final data = options.data is Map ? options.data as Map : <String, dynamic>{};
    final code = data['code']?.toString().toUpperCase() ?? '';
    final subtotal = (data['subtotal'] as num?)?.toDouble() ?? 0.0;

    ResponseBody jsonResp(int status, Map<String, dynamic> body) {
      return ResponseBody.fromString(
        jsonEncode(body),
        status,
        headers: {
          Headers.contentTypeHeader: ['application/json'],
        },
      );
    }

    if (code == 'PHUM10') {
      return jsonResp(200, {
        'data': {
          'code': 'PHUM10',
          'discount_type': 'percentage',
          'rate': 10,
          'minSubtotal': 0,
        },
      });
    }
    if (code == 'KHMER20') {
      if (subtotal < 5.0) {
        return jsonResp(400, {
          'success': false,
          'message': 'ត្រូវការចំណាយយ៉ាងតិច \$5.00',
        });
      }
      return jsonResp(200, {
        'data': {
          'code': 'KHMER20',
          'discount_type': 'percentage',
          'rate': 20,
          'minSubtotal': 5,
        },
      });
    }
    return jsonResp(404, {
      'success': false,
      'message': 'កូដបញ្ចុះតម្លៃមិនត្រឹមត្រូវទេ',
    });
  }
}

Product _makeDrink({double price = 0.5, int stock = 20}) {
  return Product(
    id: 'coke',
    name: 'Coca Cola',
    nameKm: 'កូកាកូឡា',
    nameEn: 'Coca Cola',
    description: 'Cold drink',
    price: price,
    stock: stock,
    images: const [],
    categoryId: 'beverages',
  );
}

void main() {
  test('CartNotifier clears promo properly and enforces KHMER20 minSubtotal', () async {
    final fakeDio = Dio()..httpClientAdapter = _FakePromoAdapter();
    final container = ProviderContainer(
      overrides: [dioProvider.overrideWithValue(fakeDio)],
    );
    addTearDown(container.dispose);

    final cartNotifier = container.read(cartProvider.notifier);
    cartNotifier.addToCart(_makeDrink(price: 0.50), quantity: 1);

    // KHMER20 requires >= $5.00 subtotal -> server returns 400 and is NOT bypassed
    final khmerErr = await cartNotifier.applyPromoCode('KHMER20');
    expect(khmerErr, 'ត្រូវការចំណាយយ៉ាងតិច \$5.00');
    expect(container.read(cartProvider).promoCode, isNull);
    expect(container.read(cartProvider).discountAmount, 0.0);

    // PHUM10 has no minimum -> 10% off $0.50 = $0.05
    final phumErr = await cartNotifier.applyPromoCode('PHUM10');
    expect(phumErr, isNull);
    expect(container.read(cartProvider).promoCode, 'PHUM10');
    expect(container.read(cartProvider).discountAmount, 0.05);
    expect(container.read(cartProvider).totalPrice, 0.45);

    // removePromoCode must clear promoCode completely
    cartNotifier.removePromoCode();
    expect(container.read(cartProvider).promoCode, isNull);
    expect(container.read(cartProvider).discountAmount, 0.0);

    // When subtotal >= $5.00, KHMER20 applies; dropping below $5.00 clears it
    cartNotifier.updateQuantity('coke', 10); // $5.00
    expect(await cartNotifier.applyPromoCode('KHMER20'), isNull);
    expect(container.read(cartProvider).promoCode, 'KHMER20');
    expect(container.read(cartProvider).discountAmount, 1.00);
    cartNotifier.updateQuantity('coke', 2); // $1.00 < $5.00
    expect(container.read(cartProvider).promoCode, isNull);
    expect(container.read(cartProvider).discountAmount, 0.0);
  });

  test('prepareKhqrDraftOrder and OrderEntity preserve promoCode and discount', () {
    final container = ProviderContainer();
    addTearDown(container.dispose);

    final draft = container.read(checkoutProvider.notifier).prepareKhqrDraftOrder(
      items: const [
        OrderItemEntity(
          productId: 'coke',
          name: 'Coca Cola',
          price: 0.50,
          quantity: 1,
          subtotal: 0.50,
        ),
      ],
      subtotal: 0.50,
      discount: 0.05,
      promoCode: 'PHUM10',
    );

    expect(draft.promoCode, 'PHUM10');
    expect(draft.discount, 0.05);
    expect(draft.totalAmount, 0.45);

    final roundtrip = OrderEntity.fromJson(draft.toJson());
    expect(roundtrip.promoCode, 'PHUM10');
    expect(roundtrip.discount, 0.05);
    expect(roundtrip.totalAmount, 0.45);
  });

  testWidgets('OrderSuccessScreen receipt displays subtotal and promo discount', (tester) async {
    final order = OrderEntity(
      id: 'PY-ORD-TEST123',
      userId: 'user1',
      items: const [
        OrderItemEntity(
          productId: 'coke',
          name: 'កូកាកូឡា',
          price: 0.50,
          quantity: 1,
          subtotal: 0.50,
        ),
      ],
      subtotal: 0.50,
      discount: 0.05,
      shippingFee: 0.0,
      totalAmount: 0.45,
      paymentMethod: PaymentMethod.khqr,
      shippingAddress: const {'name': 'Vatana'},
      promoCode: 'PHUM10',
      createdAt: DateTime(2026, 12, 12, 14, 15),
    );

    await tester.pumpWidget(
      ProviderScope(
        overrides: [
          ordersProvider.overrideWith(() => _TestOrdersNotifier([order])),
        ],
        child: const MaterialApp(
          home: OrderSuccessScreen(orderId: 'PY-ORD-TEST123'),
        ),
      ),
    );
    await tester.pump();

    expect(find.text('\$0.45'), findsOneWidget);
    expect(find.text('\$0.50'), findsOneWidget);
    expect(find.text('បញ្ចុះតម្លៃ (PHUM10)'), findsOneWidget);
    expect(find.text('-\$0.05'), findsOneWidget);
  });
}
