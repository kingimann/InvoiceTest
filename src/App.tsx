import { HashRouter, BrowserRouter, Navigate, Route, Routes } from 'react-router-dom'
import Layout from './components/Layout'
import Compare from './pages/Compare'
import Customers from './pages/Customers'
import Dashboard from './pages/Dashboard'
import Expenses from './pages/Expenses'
import InvoiceEditor from './pages/InvoiceEditor'
import InvoiceView from './pages/InvoiceView'
import Invoices from './pages/Invoices'
import Items from './pages/Items'
import Reports from './pages/Reports'
import SettingsPage from './pages/Settings'
import SupplierPricing from './pages/SupplierPricing'
import Vendors from './pages/Vendors'
import { AppProvider } from './store/AppStore'
import { PriceFeedProvider } from './store/PriceFeed'

// The standalone build is a single file with no server to rewrite paths, so it
// routes through the hash instead of real URLs.
const Router = import.meta.env.VITE_STANDALONE ? HashRouter : BrowserRouter

export default function App() {
  return (
    <AppProvider>
      <PriceFeedProvider>
        <Router>
          <Routes>
            <Route element={<Layout />}>
              <Route index element={<Dashboard />} />
              <Route path="invoices" element={<Invoices />} />
              <Route path="invoices/new" element={<InvoiceEditor />} />
              <Route path="invoices/:id/edit" element={<InvoiceEditor />} />
              <Route path="invoices/:id" element={<InvoiceView />} />
              <Route path="customers" element={<Customers />} />
              <Route path="items" element={<Items />} />
              <Route path="supplier-pricing" element={<SupplierPricing />} />
              <Route path="compare" element={<Compare />} />
              <Route path="expenses" element={<Expenses />} />
              <Route path="vendors" element={<Vendors />} />
              <Route path="reports" element={<Reports />} />
              <Route path="settings" element={<SettingsPage />} />
              <Route path="*" element={<Navigate to="/" replace />} />
            </Route>
          </Routes>
        </Router>
      </PriceFeedProvider>
    </AppProvider>
  )
}
