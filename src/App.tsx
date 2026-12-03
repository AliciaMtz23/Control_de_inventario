import RetiroInventario from './components/RetiroInventario'
import { ErrorBoundary } from './components/ErrorBoundary'

function App() {
  return (
    <ErrorBoundary>
      <RetiroInventario />
    </ErrorBoundary>
  )
}

export default App
