import { Component, Suspense, lazy, useLayoutEffect } from 'react'
import Navbar from './NavBar.jsx'
import { Routes, Route, useLocation, useNavigationType } from 'react-router-dom'
import Home from './Home.jsx'
import './App.css'

// Loaded on demand, so the home page doesn't download mathjs or three.
const Graph2d = lazy(() => import('./2D.jsx'))
const Graph3d = lazy(() => import('./3D.jsx'))
const Calculus = lazy(() => import('./Calculus.jsx'))
const Matrix = lazy(() => import('./Matrix.jsx'))
const Geometry = lazy(() => import('./Geometry.jsx'))
const FourFunction = lazy(() => import('./FourFunction.jsx'))

// Keeps one broken page, or a page that failed to download, from blanking the whole site.
class PageErrorBoundary extends Component {
  state = { hasFailed: false }

  static getDerivedStateFromError() {
    return { hasFailed: true }
  }

  componentDidUpdate(previousProps, previousState) {
    // Only an error that was already showing is cleared, not one thrown by the new page.
    if (previousState.hasFailed && previousProps.path !== this.props.path) {
      this.setState({ hasFailed: false })
    }
  }

  render() {
    if (!this.state.hasFailed) return this.props.children
    return (
      <main className="page-error" role="alert">
        <p>Something went wrong on this page.</p>
        {/* A reload, because React remembers a failed download until then. */}
        <button type="button" className="button button--primary" onClick={() => window.location.reload()}>
          Try again
        </button>
      </main>
    )
  }
}

export default function App() {
  const { pathname } = useLocation()
  const navigationType = useNavigationType()

  // A new page starts at the top. Back and forward keep the browser's own position.
  useLayoutEffect(() => {
    if (navigationType !== 'POP') window.scrollTo(0, 0)
  }, [pathname, navigationType])

  return (
    <>
      <Navbar />
      <div className="main-content">
        <PageErrorBoundary path={pathname}>
          <Suspense fallback={<p>Loading…</p>}>
            <Routes>
              <Route path="/" element={<Home />} />
              <Route path="/2D" element={<Graph2d />} />
              <Route path="/3D" element={<Graph3d />} />
              <Route path="/calculus" element={<Calculus />} />
              <Route path="/matrix" element={<Matrix />} />
              <Route path="/geometry" element={<Geometry />} />
              <Route path="/four-function" element={<FourFunction />} />
            </Routes>
          </Suspense>
        </PageErrorBoundary>
      </div>
      <p className="fine-print">© 2024 VisualMath. All rights reserved.</p>
    </>
  )
}

