# Visualize

A maths site for seeing equations come to life in 2D and 3D. The home page is a landscape made of equations: drag the sun or the waves and watch their equations change.

## Tools

| Page | What it does |
|---|---|
| Graphing (`/2D`) | Plots equations in 2D |
| 3D (`/3D`) | Plots surfaces in 3D |
| Calculus (`/calculus`) | Shows derivatives, tangent lines and integrals |
| Matrix (`/matrix`) | Works out matrix operations and pictures them |
| Geometry (`/geometry`) | Draws shapes and measures them |
| Four Function (`/four-function`) | A simple calculator |

## Running it

You need [Node.js](https://nodejs.org) version 24, or 22.12 and later 22 releases.

```
npm install
npm run dev
```

| Command | What it does |
|---|---|
| `npm run dev` | Starts the site on your computer |
| `npm test` | Runs the unit tests |
| `npm run lint` | Checks the code style |
| `npm run build` | Builds the site into `dist` |

The pictures in `public/art` are generated. To change them, edit `scripts/generate-artwork.mjs` and run `node scripts/generate-artwork.mjs`.

## Built with

React, Vite, React Router, math.js and three.js.
