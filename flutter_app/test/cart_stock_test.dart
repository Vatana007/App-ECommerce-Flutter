import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:flutter_app/features/cart/presentation/providers/cart_provider.dart';
import 'package:flutter_app/features/catalog/domain/entities/product.dart';

Product _makeProduct({required String id, required int stock}) {
  return Product(
    id: id,
    name: 'Coca Cola',
    nameKm: 'កូកាកូឡា',
    nameEn: 'Coca Cola',
    description: 'Drink',
    price: 0.5,
    stock: stock,
    images: const [],
    categoryId: 'beverages',
  );
}

void main() {
  test('CartNotifier blocks adding/updating beyond stock and detects out-of-stock on sync', () {
    final container = ProviderContainer();
    addTearDown(container.dispose);

    final cartNotifier = container.read(cartProvider.notifier);

    final outOfStock = _makeProduct(id: 'coke', stock: 0);
    expect(cartNotifier.addToCart(outOfStock), isNotNull);
    expect(container.read(cartProvider).isEmpty, isTrue);

    final fiveLeft = _makeProduct(id: 'coke', stock: 5);
    expect(cartNotifier.addToCart(fiveLeft, quantity: 3), isNull);
    expect(cartNotifier.addToCart(fiveLeft, quantity: 3), isNotNull);
    expect(container.read(cartProvider).totalItemCount, 3);

    expect(cartNotifier.updateQuantity('coke', 6), isNotNull);
    expect(cartNotifier.updateQuantity('coke', 5), isNull);
    expect(container.read(cartProvider).totalItemCount, 5);
    expect(cartNotifier.validateStock(), isNull);

    // Simulate another buyer reducing server stock to 2
    cartNotifier.syncProductStocks([_makeProduct(id: 'coke', stock: 2)]);
    expect(cartNotifier.validateStock(), isNotNull);

    // Simulate server stock reaching 0
    cartNotifier.syncProductStocks([_makeProduct(id: 'coke', stock: 0)]);
    expect(cartNotifier.validateStock(), isNotNull);
  });
}
