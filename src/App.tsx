import { BrowserRouter, Routes, Route } from "react-router-dom";
import { QueryClientProvider } from "@tanstack/react-query";
import { queryClient } from "./lib/queryClient";
import { AppLayout } from "./layout/AppLayout";
import { HorairesScreen, MapScreen } from "./screens/MapScreen";
import { PrivacyScreen, SettingsScreen, SourcesScreen } from "./screens/SettingsScreen";
import { NotFoundScreen } from "./screens/OtherScreens";
import { AuthCallbackScreen, TicketDetailScreen, TicketsScreen } from "./screens/TicketsScreen";
import { OrdersScreen, OrderScreen, PaymentScreen, ProfileScreen, ReductionsScreen, ServicesScreen, SurMesureScreen } from "./screens/AccountScreens";
import { RouteScreen } from "./screens/RouteScreen";

/** Route table, separate from the router so tests can use a MemoryRouter. */
export function AppRoutes() {
  return (
    <Routes>
      <Route element={<AppLayout />}>
        <Route index element={<MapScreen />} />
        <Route path="itineraire" element={<RouteScreen />} />
        {/* One screen for both (H2): picking a line keeps the same sheet. */}
        <Route path="horaires" element={<HorairesScreen />} />
        <Route path="horaires/:line" element={<HorairesScreen />} />
        <Route path="titres" element={<TicketsScreen />} />
        <Route path="titres/connexion" element={<AuthCallbackScreen />} />
        <Route path="titres/profil" element={<ProfileScreen />} />
        <Route path="titres/reductions" element={<ReductionsScreen />} />
        <Route path="titres/achats" element={<OrdersScreen />} />
        <Route path="titres/achats/:id" element={<OrderScreen />} />
        <Route path="titres/sur-mesure" element={<SurMesureScreen />} />
        <Route path="titres/services" element={<ServicesScreen />} />
        <Route path="titres/paiement" element={<PaymentScreen />} />
        <Route path="titres/:id" element={<TicketDetailScreen />} />
        <Route path="reglages" element={<SettingsScreen />} />
        <Route path="reglages/confidentialite" element={<PrivacyScreen />} />
        <Route path="reglages/sources" element={<SourcesScreen />} />
        <Route path="*" element={<NotFoundScreen />} />
      </Route>
    </Routes>
  );
}

export default function App() {
  return (
    <QueryClientProvider client={queryClient}>
      {/* "/neve" on GitHub Pages, "/" elsewhere (vite.config.ts `base`). */}
      <BrowserRouter basename={import.meta.env.BASE_URL.replace(/\/$/, "") || "/"}>
        <AppRoutes />
      </BrowserRouter>
    </QueryClientProvider>
  );
}
