export const CONTRACT_VERSION = "1.0" as const;

export type RemoteName = "map" | "products" | "cart";
export type MessageSource = "shell" | RemoteName;

export type Store = {
  id: string;
  name: string;
  address: string;
  distance: string;
};

export type Product = {
  id: string;
  name: string;
  price: number;
  image: string;
  category: string;
  storeIds: string[];
  available?: number;
};

export type CartItem = Product & { quantity: number; selectedStoreId?: string };

export type Activity = {
  id: string;
  userId: string;
  action: string;
  detail: string;
  timestamp: number;
};

export type DemoFaults = {
  slowProducts?: boolean;
  cartUnavailable?: boolean;
  cartCrash?: boolean;
  contractMismatch?: boolean;
  invalidPayload?: boolean;
  apiError?: boolean;
  websocketOffline?: boolean;
  cssConflict?: boolean;
  cssSharedDom?: boolean;
};

export type ShopLiteMessage = {
  version: typeof CONTRACT_VERSION;
  source: MessageSource;
  type:
    | "remote:ready"
    | "remote:error"
    | "store:selected"
    | "catalog:set-store"
    | "cart:item-requested"
    | "cart:add-item"
    | "cart:changed"
    | "cart:item-rejected"
    | "catalog:refresh"
    | "connection:changed"
    | "demo:set-faults"
    | "demo:reset";
  payload: unknown;
  traceId: string;
  timestamp: number;
};

export function createMessage(
  source: MessageSource,
  type: ShopLiteMessage["type"],
  payload: unknown = {},
): ShopLiteMessage {
  return {
    version: CONTRACT_VERSION,
    source,
    type,
    payload,
    traceId: crypto.randomUUID(),
    timestamp: Date.now(),
  };
}

export function isShopLiteMessage(value: unknown): value is ShopLiteMessage {
  if (!value || typeof value !== "object") return false;
  const message = value as Partial<ShopLiteMessage>;
  return (
    message.version === CONTRACT_VERSION &&
    typeof message.source === "string" &&
    typeof message.type === "string" &&
    typeof message.traceId === "string" &&
    typeof message.timestamp === "number"
  );
}

export function formatCurrency(value: number): string {
  return new Intl.NumberFormat("vi-VN", {
    style: "currency",
    currency: "VND",
  }).format(value);
}
