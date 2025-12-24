import { Link } from "react-router-dom";
import './Navbar.css'

function navBar() {
    return (
        <div className="navbar">
            <h1 className="brand-name">Visualize</h1>
            <div className="nav-texts">
                <p>Math Tools</p>
                <p>Resources</p>
                <p>Partnership</p>
            </div>
            <div className="nav-links"> 
                <button className="login-button"><Link to="/Login">Login</Link></button>
                <button className="signup-button"><Link to="/3D">Sign-up</Link></button>
            </div>
        </div>
    )
}

export default navBar;