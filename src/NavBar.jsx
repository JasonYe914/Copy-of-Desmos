import { Link } from "react-router-dom";
import { useEffect, useRef, useState } from "react";
import './Navbar.css'

const TOOLS = [
    { name: "3D", path: "/3D" },
    { name: "Graphing", path: "/2D" },
    { name: "Geometry", path: "/geometry" },
    { name: "Matrix", path: "/matrix" },
    { name: "Four Function", path: "/four-function" },
    { name: "Calculus", path: "/calculus" },
];

function ToolsMenu() {
    const [isOpen, setIsOpen] = useState(false);
    const containerRef = useRef(null);
    const buttonRef = useRef(null);

    useEffect(() => {
        if (!isOpen) return;

        function closeIfOutside(event) {
            if (!containerRef.current.contains(event.target)) setIsOpen(false);
        }

        function closeOnEscape(event) {
            if (event.key !== "Escape") return;
            setIsOpen(false);
            buttonRef.current.focus();
        }

        document.addEventListener("pointerdown", closeIfOutside);
        document.addEventListener("focusin", closeIfOutside);
        document.addEventListener("keydown", closeOnEscape);
        return () => {
            document.removeEventListener("pointerdown", closeIfOutside);
            document.removeEventListener("focusin", closeIfOutside);
            document.removeEventListener("keydown", closeOnEscape);
        };
    }, [isOpen]);

    return (
        <div className="tools" ref={containerRef}>
            <button
                ref={buttonRef}
                type="button"
                className="tools-menu-button"
                aria-expanded={isOpen}
                aria-controls="tools-menu"
                onClick={() => setIsOpen(!isOpen)}
            >
                Math Tools
                <span className="tools-caret" aria-hidden="true" />
            </button>
            <ul className="tools-menu" id="tools-menu" hidden={!isOpen}>
                {TOOLS.map(tool => (
                    <li key={tool.path}>
                        <Link to={tool.path} onClick={() => setIsOpen(false)}>{tool.name}</Link>
                    </li>
                ))}
            </ul>
        </div>
    )
}

function NavBar() {
    return (
        <div className="navbar">
            <Link className="brand" to="/">
                <img src="/art/logo.svg" alt="" width="32" height="32" />
                <h1 className="brand-name">Visualize</h1>
            </Link>
            <div className="nav-texts">
                <ToolsMenu />
                <p>Resources</p>
                <p>Partnership</p>
            </div>
        </div>
    )
}

export default NavBar;
