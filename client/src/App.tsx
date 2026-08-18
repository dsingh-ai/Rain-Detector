// Weather Office Editorial: keep the shell quiet, spacious and operational. The page owns the visual hierarchy.
import ErrorBoundary from "./components/ErrorBoundary";
import Home from "./pages/Home";

export default function App() {
  return (
    <ErrorBoundary>
      <Home />
    </ErrorBoundary>
  );
}

