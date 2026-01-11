import { Link } from 'react-router-dom'
import './Home.css'

export default function Home() {
  return (
    <div className="home-container">
        <div className="text-container">
          <h1 className="header-one">Welcome to Visualize</h1>
          <h2 className="header-two">Bring equations to life in both 2D and 3D!</h2>
          <div className="nav-buttons"> 
            <button className="twod-button"><Link to="/2D">2D Graph</Link></button>
            <button className="threed-button"><Link to="/3D">3D Graph</Link></button>
          </div>
          <div className="images-container">
            <div className="group">
              <img className="image-one" src="/3d.png" alt="2D Graph Sample" />
              <img className="image-two" src="/graphing.png" alt="3D Graph Sample" />
              <img className ="image-three" src="/geometry.png" alt="2D Equation Sample" />
              <img className ="image-four" src="/matrix.png" alt="3D Equation Sample" />
              <img className ="image-five" src="/four-function.png" alt="3D Equation Sample" />
            </div>
            <div aria-hidden className="group">
              <img className="image-one" src="/3d.png" alt="2D Graph Sample" />
              <img className="image-two" src="/graphing.png" alt="3D Graph Sample" />
              <img className ="image-three" src="/geometry.png" alt="2D Equation Sample" />
              <img className ="image-four" src="/matrix.png" alt="3D Equation Sample" />
              <img className ="image-five" src="/four-function.png" alt="3D Equation Sample" />
            </div>
            <div aria-hidden className="group">
              <img className="image-one" src="/3d.png" alt="2D Graph Sample" />
              <img className="image-two" src="/graphing.png" alt="3D Graph Sample" />
              <img className ="image-three" src="/geometry.png" alt="2D Equation Sample" />
              <img className ="image-four" src="/matrix.png" alt="3D Equation Sample" />
              <img className ="image-five" src="/four-function.png" alt="3D Equation Sample" />
            </div>
          </div>
        </div>
    </div>
  )
}
