import { createSSActivewearAdapter } from './ssactivewear.js'

/**
 * Supplier registry. Adding a distributor means writing one adapter with the
 * same shape (`searchStyles`, `fetchProducts`, `status`) and listing it here —
 * nothing in the React app is S&S-specific.
 */
export function createSupplierRegistry(env = process.env) {
  const adapters = [createSSActivewearAdapter(env)]
  const byId = new Map(adapters.map((a) => [a.id, a]))
  return {
    list: () => adapters.map((a) => a.status()),
    get: (id) => byId.get(id),
    all: () => adapters,
  }
}
