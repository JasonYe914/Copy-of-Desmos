import { useRef, useEffect } from 'react'

function Graph2d(){
    const canvasRef = useRef(null)
    
    useEffect(() => {
        const scale = 50; 
        const canvas = canvasRef.current 
        const context = canvas.getContext('2d') 
        const height = canvas.height;
        const width = canvas.width;
    
        function coordToPixel(x, y) {
          const pixelX = width / 2 + x * scale;
          const pixelY = height / 2 - y * scale;
          return { pixelX, pixelY };
        } 
    
        context.fillStyle = 'white'; 
        context.fillRect(0, 0, context.canvas.width, context.canvas.height); 
        context.strokeStyle = 'black'; 
        context.lineWidth = 1; 
    
        //X axis
        context.beginPath(); 
        context.moveTo(0, height / 2); 
        context.lineTo(width, height / 2); 
        context.stroke(); 
    
        //Y axis 
        context.beginPath(); 
        context.moveTo(width / 2, 0); 
        context.lineTo(width / 2, height); 
        context.stroke(); 
        
      }, []); 
    
      return (
        <>
          <canvas className="canva" 
            ref={canvasRef} 
            width={800} 
            height={600} 
          />
        </>
      )
} 

export default Graph2d; 