import type { Product } from "@shoplite/contracts";

// Cross-frame messages must contain plain data, never Vue reactive proxies.
export function productRequest(product: Product, storeId: string) {
  return {
    id: product.id,
    name: product.name,
    price: product.price,
    image: product.image,
    category: product.category,
    storeIds: [...product.storeIds],
    available: product.available,
    storeId,
    quantity: 1,
  };
}
