import { Link } from "react-router-dom";
import './Navbar.css'

function navBar() {
    return (
        <div className="navbar">
            <Link className="brand" to="/">
                <img src="/art/logo.svg" alt="" width="32" height="32" />
                <h1 className="brand-name">Visualize</h1>
            </Link>
            <div className="nav-texts">
                <p>Math Tools</p>
                <p>Resources</p>
                <p>Partnership</p>
            </div>
        </div>
    )
}

export default navBar;
