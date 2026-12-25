import { Suspense, lazy } from 'react'
import Navbar from './NavBar.jsx'
import { Routes, Route, Link } from 'react-router-dom'
import Home from './Home.jsx'
import './App.css'

// Loaded on demand, so the home page doesn't download mathjs or three.
const Graph2d = lazy(() => import('./2D.jsx'))
const Graph3d = lazy(() => import('./3D.jsx'))
const Calculus = lazy(() => import('./Calculus.jsx'))
const Matrix = lazy(() => import('./Matrix.jsx'))
const Geometry = lazy(() => import('./Geometry.jsx'))
const FourFunction = lazy(() => import('./FourFunction.jsx'))

export default function App() {
  return (
    <>
      <Navbar />
      <div className="main-content">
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
      </div>
      <p className="fine-print">© 2024 VisualMath. All rights reserved.</p>
    </>
  )
}

