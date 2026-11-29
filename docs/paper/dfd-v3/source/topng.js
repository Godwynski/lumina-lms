// SVG to PNG with sharp: node topng.js in.svg out.png scale (72 dpi x scale)
const sharp = require('D:/Documents/Projects/thesis/node_modules/sharp');
const [,, svg, png, scale] = process.argv;
const dpi=72*Math.sqrt(parseFloat(scale||'4.1667'));  // sharp applies density to both pt units and raster scale
sharp(svg,{density:dpi,limitInputPixels:false}).flatten({background:'#fff'}).png().withMetadata({density:Math.round(dpi)}).toFile(png).then(i=>console.log(i.width,i.height),e=>{console.error(e);process.exit(1)});
