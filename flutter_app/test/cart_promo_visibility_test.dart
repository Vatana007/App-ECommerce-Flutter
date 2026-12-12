import 'dart:convert';
import 'dart:typed_data';
import 'package:dio/dio.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:flutter_app/core/network/dio_client.dart';
import 'package:flutter_app/features/cart/domain/entities/cart_item.dart';
import 'package:flutter_app/features/cart/presentation/providers/cart_provider.dart';
import 'package:flutter_app/features/cart/presentation/screens/cart_screen.dart';
import 'package:flutter_app/features/catalog/domain/entities/product.dart';

class _TestCartNotifier extends CartNotifier {
  final CartState seed;
  _TestCartNotifier(this.seed);

  @override
  CartState build() => seed;
}

class _PromoScenarioAdapter implements HttpClientAdapter {
  final List<Map<String, dynamic>> activePromos;
  _PromoScenarioAdapter(this.activePromos);

  @override
  void close({bool force = false}) {}

  @override
  Future<ResponseBody> fetch(
    RequestOptions options,
    Stream<Uint8List>? requestStream,
    Future<void>? cancelFuture,
  ) async {
    ResponseBody jsonResp(int status, Map<String, dynamic> body) {
      return ResponseBody.fromString(
        jsonEncode(body),
        status,
        headers: {
          Headers.contentTypeHeader: ['application/json'],
        },
      );
    }

    if (options.path == '/promos' && options.method == 'GET') {
      return jsonResp(200, {'data': activePromos});
    }

    if (options.path == '/promos/validate' && options.method == 'POST') {
      final data = options.data is Map ? options.data as Map : <String, dynamic>{};
      final clean = data['code']?.toString().trim().toUpperCase() ?? '';
      final match = activePromos.cast<Map<String, dynamic>?>().firstWhere(
            (p) => p?['code'] == clean,
            orElse: () => null,
          );
      if (match == null) {
        return jsonResp(400, {
          'success': false,
          'message': 'កូដបញ្ចុះតម្លៃមិនត្រឹមត្រូវ ឬផ្អាកដំណើរការ',
        });
      }
      return jsonResp(200, {'data': match});
    }

    return jsonResp(404, {'success': false});
  }
}

const _sampleDish = Product(
  id: 'coke',
  name: 'Coca Cola',
  nameKm: 'កូកាកូឡា',
  nameEn: 'Coca Cola',
  description: 'Cold drink',
  price: 1.00,
  stock: 10,
  images: [],
  categoryId: 'beverages',
);

void main() {
  testWidgets(
    'CartScreen hides promo input & apply button when all admin promos are paused and removes suggestions',
    (tester) async {
      final fakeDio = Dio()..httpClientAdapter = _PromoScenarioAdapter(const []);
      const cartWithStalePromo = CartState(
        items: {'coke': CartItem(product: _sampleDish, quantity: 1)},
        promoCode: 'PHUM10',
        discountPercent: 0.10,
      );

      late ProviderContainer container;
      await tester.pumpWidget(
        ProviderScope(
          overrides: [
            dioProvider.overrideWithValue(fakeDio),
            cartProvider.overrideWith(() => _TestCartNotifier(cartWithStalePromo)),
          ],
          child: Builder(
            builder: (context) {
              container = ProviderScope.containerOf(context);
              return const MaterialApp(home: CartScreen());
            },
          ),
        ),
      );
      await tester.pumpAndSettle();

      expect(find.text('កូដណែនាំ៖'), findsNothing);
      expect(find.text('PHUM10'), findsNothing);
      expect(find.text('KHMER20'), findsNothing);
      expect(find.text('បញ្ចូលកូដបញ្ចុះតម្លៃ...'), findsNothing);
      expect(find.text('អនុវត្ត'), findsNothing);
      expect(container.read(cartProvider).promoCode, isNull);
      expect(container.read(cartProvider).discountAmount, 0.0);
    },
  );

  testWidgets(
    'CartScreen shows promo input & apply button when admin has 1 active promo (and hides កូដណែនាំ)',
    (tester) async {
      final fakeDio = Dio()
        ..httpClientAdapter = _PromoScenarioAdapter(const [
          {
            'code': 'PHUM10',
            'discount_type': 'percentage',
            'rate': 10,
            'minSubtotal': 0,
          },
        ]);
      const cartSeed = CartState(
        items: {'coke': CartItem(product: _sampleDish, quantity: 1)},
      );

      await tester.pumpWidget(
        ProviderScope(
          overrides: [
            dioProvider.overrideWithValue(fakeDio),
            cartProvider.overrideWith(() => _TestCartNotifier(cartSeed)),
          ],
          child: const MaterialApp(home: CartScreen()),
        ),
      );
      await tester.pumpAndSettle();

      expect(find.text('កូដណែនាំ៖'), findsNothing);
      expect(find.text('បញ្ចូលកូដបញ្ចុះតម្លៃ...'), findsOneWidget);
      expect(find.text('អនុវត្ត'), findsOneWidget);

      await tester.enterText(find.byType(TextFormField), 'PHUM10');
      await tester.tap(find.text('អនុវត្ត'));
      await tester.pumpAndSettle();

      expect(find.text('កំពុងប្រើប្រាស់កូដ៖ PHUM10'), findsOneWidget);
      expect(find.text('-\$0.10'), findsOneWidget);
    },
  );

  testWidgets(
    'CartScreen shows promo input & apply button when admin has many active promos (without កូដណែនាំ)',
    (tester) async {
      final fakeDio = Dio()
        ..httpClientAdapter = _PromoScenarioAdapter(const [
          {
            'code': 'PHUM10',
            'discount_type': 'percentage',
            'rate': 10,
            'minSubtotal': 0,
          },
          {
            'code': 'VIP25',
            'discount_type': 'percentage',
            'rate': 25,
            'minSubtotal': 0,
          },
        ]);
      const cartSeed = CartState(
        items: {'coke': CartItem(product: _sampleDish, quantity: 1)},
      );

      await tester.pumpWidget(
        ProviderScope(
          overrides: [
            dioProvider.overrideWithValue(fakeDio),
            cartProvider.overrideWith(() => _TestCartNotifier(cartSeed)),
          ],
          child: const MaterialApp(home: CartScreen()),
        ),
      );
      await tester.pumpAndSettle();

      expect(find.text('កូដណែនាំ៖'), findsNothing);
      expect(find.text('បញ្ចូលកូដបញ្ចុះតម្លៃ...'), findsOneWidget);
      expect(find.text('អនុវត្ត'), findsOneWidget);
    },
  );
}
