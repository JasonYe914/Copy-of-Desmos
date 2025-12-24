import Navbar from './Navbar.jsx'
import { Routes, Route } from 'react-router-dom'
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
    </>
  )
}

