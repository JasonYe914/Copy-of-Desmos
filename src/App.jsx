import Navbar from './NavBar.jsx'
import { Routes, Route, Link } from 'react-router-dom'
import Home from './Home.jsx'
import Graph2d from './2D.jsx'
import './App.css'

export default function App() {
  return (
    <>
      <Navbar />
      <div className="main-content">
        <Routes> 
          <Route path="/" element={<Home />} />
          <Route path="/2D" element={<Graph2d />} />
        </Routes>
      </div>
      <p className="fine-print">© 2024 VisualMath. All rights reserved.</p>
    </>
  )
}

