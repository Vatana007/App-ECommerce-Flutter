import 'package:dio/dio.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_app/core/network/dio_client.dart';
import 'package:flutter_app/features/catalog/domain/entities/product.dart';
import 'package:flutter_app/features/cart/domain/entities/cart_item.dart';

class CartState {
  final Map<String, CartItem> items;
  final String? promoCode;
  final double discountPercent; // e.g. 0.10 for 10%
  final double fixedDiscount;   // e.g. 3.00 for $3
  final double minSubtotal;

  const CartState({
    this.items = const {},
    this.promoCode,
    this.discountPercent = 0.0,
    this.fixedDiscount = 0.0,
    this.minSubtotal = 0.0,
  });

  List<CartItem> get itemList => items.values.toList();
  int get totalItemCount => items.values.fold(0, (sum, item) => sum + item.quantity);
  double get subtotal => items.values.fold(0.0, (sum, item) => sum + item.subtotal);
  double get discountAmount {
    final raw = (subtotal * discountPercent) + fixedDiscount;
    final capped = raw > subtotal ? subtotal : raw;
    return double.parse(capped.toStringAsFixed(2));
  }
  double get totalPrice {
    final total = subtotal - discountAmount;
    return total > 0 ? double.parse(total.toStringAsFixed(2)) : 0.0;
  }
  bool get isEmpty => items.isEmpty;

  CartState copyWith({
    Map<String, CartItem>? items,
    String? promoCode,
    double? discountPercent,
    double? fixedDiscount,
    double? minSubtotal,
    bool clearPromo = false,
  }) {
    return CartState(
      items: items ?? this.items,
      promoCode: clearPromo ? null : (promoCode ?? this.promoCode),
      discountPercent: clearPromo ? 0.0 : (discountPercent ?? this.discountPercent),
      fixedDiscount: clearPromo ? 0.0 : (fixedDiscount ?? this.fixedDiscount),
      minSubtotal: clearPromo ? 0.0 : (minSubtotal ?? this.minSubtotal),
    );
  }
}

class CartNotifier extends Notifier<CartState> {
  @override
  CartState build() => const CartState();

  /// Adds [product] to the cart respecting available [Product.stock].
  /// Returns `null` on success, or a user-facing error message when out of stock.
  String? addToCart(Product product, {int quantity = 1}) {
    if (quantity <= 0) return 'ចំនួនមុខម្ហូបមិនត្រឹមត្រូវទេ';
    if (product.isOutOfStock) {
      return '${product.displayName} អស់ស្តុកហើយ';
    }

    final currentMap = Map<String, CartItem>.from(state.items);
    final existing = currentMap[product.id];
    final nextQuantity = (existing?.quantity ?? 0) + quantity;
    if (nextQuantity > product.stock) {
      return '${product.displayName} នៅសល់ស្តុកតែ ${product.stock} ប៉ុណ្ណោះ';
    }

    currentMap[product.id] = existing != null
        ? existing.copyWith(product: product, quantity: nextQuantity)
        : CartItem(product: product, quantity: quantity);
    state = state.copyWith(items: currentMap);
    return null;
  }

  /// Updates an item's quantity in the cart respecting [Product.stock].
  /// Returns `null` on success, or a user-facing error message when exceeding stock.
  String? updateQuantity(String productId, int newQuantity) {
    if (newQuantity <= 0) {
      removeFromCart(productId);
      return null;
    }
    final currentMap = Map<String, CartItem>.from(state.items);
    final existing = currentMap[productId];
    if (existing == null) return null;

    if (existing.product.isOutOfStock) {
      return '${existing.product.displayName} អស់ស្តុកហើយ';
    }
    if (newQuantity > existing.product.stock) {
      return '${existing.product.displayName} នៅសល់ស្តុកតែ ${existing.product.stock} ប៉ុណ្ណោះ';
    }

    currentMap[productId] = existing.copyWith(quantity: newQuantity);
    final nextSubtotal =
        currentMap.values.fold(0.0, (sum, item) => sum + item.subtotal);
    final clearPromo =
        state.promoCode != null && nextSubtotal < state.minSubtotal;
    state = state.copyWith(items: currentMap, clearPromo: clearPromo);
    return null;
  }

  /// Refreshes cart items with the latest [Product] metadata (including stock).
  void syncProductStocks(List<Product> latestProducts) {
    if (state.items.isEmpty || latestProducts.isEmpty) return;
    final byId = {for (final p in latestProducts) p.id: p};
    bool changed = false;
    final updated = <String, CartItem>{};
    for (final entry in state.items.entries) {
      final latest = byId[entry.key];
      if (latest != null) {
        updated[entry.key] = entry.value.copyWith(product: latest);
        changed = true;
      } else {
        updated[entry.key] = entry.value;
      }
    }
    if (changed) {
      state = state.copyWith(items: updated);
    }
  }

  /// Checks whether every item currently in the cart has enough stock.
  /// Returns `null` when all items are available, or an error message otherwise.
  String? validateStock() {
    for (final item in state.items.values) {
      if (item.product.isOutOfStock) {
        return 'មុខម្ហូប "${item.product.displayName}" អស់ស្តុកហើយ សូមដកចេញពីកន្ត្រក';
      }
      if (item.quantity > item.product.stock) {
        return 'មុខម្ហូប "${item.product.displayName}" នៅសល់ស្តុកតែ ${item.product.stock} ប៉ុណ្ណោះ (អ្នកបានរើស ${item.quantity})';
      }
    }
    return null;
  }

  void removeFromCart(String productId) {
    final currentMap = Map<String, CartItem>.from(state.items);
    currentMap.remove(productId);
    final nextSubtotal =
        currentMap.values.fold(0.0, (sum, item) => sum + item.subtotal);
    final clearPromo = currentMap.isEmpty ||
        (state.promoCode != null && nextSubtotal < state.minSubtotal);
    state = state.copyWith(items: currentMap, clearPromo: clearPromo);
  }

  /// Validates and applies a promo code against the backend (`/promos/validate`).
  /// Returns `null` on success, or a user-facing error message on failure.
  Future<String?> applyPromoCode(String code) async {
    final clean = code.trim().toUpperCase();
    if (clean.isEmpty) return 'សូមបញ្ចូលកូដបញ្ចុះតម្លៃ';

    try {
      final dio = ref.read(dioProvider);
      final response = await dio.post('/promos/validate', data: {
        'code': clean,
        'subtotal': state.subtotal,
      });

      if (response.statusCode == 200 && response.data is Map) {
        final data = response.data['data'];
        if (data is Map) {
          final discountType = data['discount_type']?.toString();
          final rate = (data['rate'] as num?)?.toDouble() ?? 0.0;
          final minSubtotal = (data['minSubtotal'] as num?)?.toDouble() ?? 0.0;

          if (discountType == 'percentage') {
            state = state.copyWith(
              promoCode: clean,
              discountPercent: rate / 100.0,
              fixedDiscount: 0.0,
              minSubtotal: minSubtotal,
            );
          } else {
            state = state.copyWith(
              promoCode: clean,
              discountPercent: 0.0,
              fixedDiscount: rate,
              minSubtotal: minSubtotal,
            );
          }
          return null;
        }
      }
      return 'កូដបញ្ចុះតម្លៃមិនត្រឹមត្រូវទេ';
    } on DioException catch (e) {
      // If the server explicitly responded (e.g. 400 minSubtotal or 404 invalid code),
      // never fall back to local hardcoded promos — surface the exact server reason.
      if (e.response != null) {
        final respData = e.response?.data;
        final serverMsg =
            respData is Map ? respData['message']?.toString() : null;
        return serverMsg ?? 'កូដបញ្ចុះតម្លៃមិនត្រឹមត្រូវទេ';
      }
    } catch (_) {
      // Network/connection failure -> fall back to offline demo rules below.
    }

    if (clean == 'PHUM10' || clean == 'DISCOUNT10' || clean == 'PROMO10') {
      state = state.copyWith(
        promoCode: clean,
        discountPercent: 0.10,
        fixedDiscount: 0.0,
        minSubtotal: 0.0,
      );
      return null;
    } else if (clean == 'KHMER20' || clean == 'VIP20') {
      if (state.subtotal < 5.0) {
        return 'ត្រូវការចំណាយយ៉ាងតិច \$5.00';
      }
      state = state.copyWith(
        promoCode: clean,
        discountPercent: 0.20,
        fixedDiscount: 0.0,
        minSubtotal: 5.0,
      );
      return null;
    } else if (clean == 'FREESHIP') {
      state = state.copyWith(
        promoCode: clean,
        discountPercent: 0.0,
        fixedDiscount: 3.0,
        minSubtotal: 0.0,
      );
      return null;
    }
    return 'កូដបញ្ចុះតម្លៃមិនត្រឹមត្រូវទេ';
  }

  void removePromoCode() {
    state = state.copyWith(clearPromo: true);
  }

  void clearCart() {
    state = const CartState();
  }
}

class ActivePromo {
  final String code;
  final String discountType;
  final double rate;
  final double minSubtotal;
  final String description;

  const ActivePromo({
    required this.code,
    required this.discountType,
    required this.rate,
    required this.minSubtotal,
    required this.description,
  });

  factory ActivePromo.fromJson(Map<String, dynamic> json) {
    return ActivePromo(
      code: (json['code'] ?? '').toString().trim().toUpperCase(),
      discountType: (json['discount_type'] ?? 'percentage').toString(),
      rate: (json['rate'] as num?)?.toDouble() ?? 0.0,
      minSubtotal: (json['minSubtotal'] as num?)?.toDouble() ?? 0.0,
      description: (json['description'] ?? '').toString().trim(),
    );
  }
}

final activePromosProvider =
    FutureProvider.autoDispose<List<ActivePromo>>((ref) async {
  final dio = ref.read(dioProvider);
  final response = await dio.get('/promos');
  final rawList = response.data is Map ? response.data['data'] : null;
  if (rawList is! List) return const [];
  return rawList
      .whereType<Map>()
      .map((item) => ActivePromo.fromJson(Map<String, dynamic>.from(item)))
      .where((promo) => promo.code.isNotEmpty)
      .toList();
});

final cartProvider = NotifierProvider<CartNotifier, CartState>(CartNotifier.new);
