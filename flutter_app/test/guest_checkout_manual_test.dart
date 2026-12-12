import 'dart:convert';
import 'dart:typed_data';
import 'package:dio/dio.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:go_router/go_router.dart';
import 'package:flutter_app/core/network/dio_client.dart';
import 'package:flutter_app/features/auth/presentation/providers/customer_auth_provider.dart';
import 'package:flutter_app/features/cart/domain/entities/cart_item.dart';
import 'package:flutter_app/features/cart/presentation/providers/cart_provider.dart';
import 'package:flutter_app/features/catalog/domain/entities/product.dart';
import 'package:flutter_app/features/checkout/presentation/providers/checkout_provider.dart';
import 'package:flutter_app/features/checkout/presentation/screens/checkout_screen.dart';

class _GuestAuthNotifier extends CustomerAuthNotifier {
  @override
  CustomerAuthState build() => const CustomerAuthState();
}

class _SeededCartNotifier extends CartNotifier {
  final CartState seed;
  _SeededCartNotifier(this.seed);

  @override
  CartState build() => seed;
}

class _LiveStockAdapter implements HttpClientAdapter {
  @override
  void close({bool force = false}) {}

  @override
  Future<ResponseBody> fetch(
    RequestOptions options,
    Stream<Uint8List>? requestStream,
    Future<void>? cancelFuture,
  ) async {
    return ResponseBody.fromString(
      jsonEncode({
        'data': [
          {
            'id': 'coke',
            'name': 'Coca Cola',
            'name_km': 'កូកាកូឡា',
            'name_en': 'Coca Cola',
            'description': 'Cold drink',
            'price': 0.5,
            'stock': 10,
            'images': <String>[],
            'category_id': 'beverages',
          },
        ],
      }),
      200,
      headers: {
        Headers.contentTypeHeader: ['application/json'],
      },
    );
  }
}

void main() {
  test('Guest CheckoutNotifier starts with empty manual address fields', () {
    final container = ProviderContainer(
      overrides: [
        customerAuthProvider.overrideWith(_GuestAuthNotifier.new),
      ],
    );
    addTearDown(container.dispose);

    final addr = container.read(checkoutProvider).address;
    expect(addr.name, isEmpty);
    expect(addr.phone, isEmpty);
    expect(addr.city, isEmpty);
    expect(addr.street, isEmpty);
  });

  testWidgets(
    'Guest CheckoutScreen has no autofill, validates all required fields, and proceeds after manual input',
    (tester) async {
      const product = Product(
        id: 'coke',
        name: 'Coca Cola',
        nameKm: 'កូកាកូឡា',
        nameEn: 'Coca Cola',
        description: 'Cold drink',
        price: 0.50,
        stock: 10,
        images: [],
        categoryId: 'beverages',
      );
      const seededCart = CartState(
        items: {
          'coke': CartItem(product: product, quantity: 2),
        },
      );
      final fakeDio = Dio()..httpClientAdapter = _LiveStockAdapter();

      final router = GoRouter(
        routes: [
          GoRoute(
            path: '/',
            builder: (_, _) => const CheckoutScreen(),
          ),
          GoRoute(
            path: '/khqr-payment',
            builder: (_, _) => const Scaffold(
              body: Center(child: Text('KHQR_PAYMENT_ROUTE')),
            ),
          ),
        ],
      );

      await tester.pumpWidget(
        ProviderScope(
          overrides: [
            customerAuthProvider.overrideWith(_GuestAuthNotifier.new),
            cartProvider.overrideWith(() => _SeededCartNotifier(seededCart)),
            dioProvider.overrideWithValue(fakeDio),
          ],
          child: MaterialApp.router(routerConfig: router),
        ),
      );
      await tester.pumpAndSettle();

      // Verify guest sees manual-entry prompts, not hardcoded defaults.
      expect(find.text('សូមបញ្ចូលព័ត៌មានអ្នកទទួល'), findsOneWidget);
      expect(find.text('បញ្ចូល'), findsOneWidget);
      expect(find.text('អតិថិជន'), findsNothing);
      expect(find.text('012 888 999'), findsNothing);

      // Proceeding with empty fields must block navigation and open the address sheet.
      await tester.tap(find.textContaining('បន្តទៅទូទាត់ Bakong KHQR'));
      await tester.pumpAndSettle();
      expect(find.text('KHQR_PAYMENT_ROUTE'), findsNothing);
      expect(find.text('រក្សាទុកអាសយដ្ឋាន'), findsOneWidget);

      // Saving empty fields inside the sheet must fail validation and keep the sheet open.
      await tester.tap(find.text('រក្សាទុកអាសយដ្ឋាន'));
      await tester.pumpAndSettle();
      expect(find.text('រក្សាទុកអាសយដ្ឋាន'), findsOneWidget);

      // Fill all required fields manually: name, phone, city dropdown, street.
      final textFields = find.byType(TextFormField);
      await tester.enterText(textFields.at(0), 'សុខ ដារ៉ា');
      await tester.enterText(textFields.at(1), '012345678');

      await tester.tap(find.byType(DropdownButtonFormField<String>));
      await tester.pumpAndSettle();
      await tester.tap(find.text('ភ្នំពេញ').last);
      await tester.pumpAndSettle();

      await tester.enterText(textFields.at(2), 'ផ្ទះលេខ ២៥, ផ្លូវ ២៧១');
      await tester.pumpAndSettle();

      // Save should now succeed and dismiss the bottom sheet.
      await tester.tap(find.text('រក្សាទុកអាសយដ្ឋាន'));
      await tester.pumpAndSettle();
      expect(find.text('រក្សាទុកអាសយដ្ឋាន'), findsNothing);
      expect(find.text('សុខ ដារ៉ា  •  012345678'), findsOneWidget);

      // Proceeding to Bakong KHQR should now navigate cleanly.
      await tester.tap(find.textContaining('បន្តទៅទូទាត់ Bakong KHQR'));
      await tester.pumpAndSettle();
      expect(find.text('KHQR_PAYMENT_ROUTE'), findsOneWidget);
    },
  );
}
