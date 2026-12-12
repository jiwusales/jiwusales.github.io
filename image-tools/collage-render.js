const textFonts={
 sans:'"PingFang TC", "Microsoft JhengHei", "Noto Sans TC", sans-serif',
 serif:'"Songti TC", "PMingLiU", "Noto Serif TC", serif',
 kai:'"Kaiti TC", "DFKai-SB", "KaiTi", "Songti TC", serif',
};

function imageAspect(image) {
 const width=image.naturalWidth||image.width;
 const height=image.naturalHeight||image.height;
 return width/height;
}

function centeredBounds(layer,width,height) {
 return {x:layer.x-width/2,y:layer.y-height/2,width,height};
}

function textLines(layer) {
 const lines=layer.text.split(/\r\n?|\n/);
 const spacing=layer.size*1.25;
 const firstY=layer.y-spacing*(lines.length-1)/2;
 return lines.map((text,index)=>({text,y:firstY+spacing*index}));
}

function setTextStyle(context,layer) {
 context.font=layer.size+'px '+(textFonts[layer.font]||textFonts.sans);
 context.textAlign='center';
 context.textBaseline='middle';
}

export function layerBounds(context,layer) {
 if(layer.kind==='image')return centeredBounds(layer,layer.width,layer.width/imageAspect(layer.image));

 const lines=textLines(layer);
 let left=layer.x-layer.size/4,right=layer.x+layer.size/4;
 let top=lines[0].y-layer.size/2,bottom=lines.at(-1).y+layer.size/2;
 context.save();
 setTextStyle(context,layer);
 for(const {text,y} of lines){
  const metrics=context.measureText(text);
  left=Math.min(left,layer.x-Math.max(metrics.width/2,metrics.actualBoundingBoxLeft||0));
  right=Math.max(right,layer.x+Math.max(metrics.width/2,metrics.actualBoundingBoxRight||0));
  top=Math.min(top,y-(metrics.actualBoundingBoxAscent||0));
  bottom=Math.max(bottom,y+(metrics.actualBoundingBoxDescent||0));
 }
 context.restore();

 const edge=layer.strokeWidth/2;
 return {x:left-edge,y:top-edge,width:right-left+layer.strokeWidth,height:bottom-top+layer.strokeWidth};
}

function drawText(context,layer) {
 const lines=textLines(layer);
 setTextStyle(context,layer);
 if(layer.strokeWidth>0){
  context.lineWidth=layer.strokeWidth;
  context.lineJoin='round';
  context.strokeStyle=layer.stroke;
  for(const {text,y} of lines)context.strokeText(text,layer.x,y);
 }
 context.fillStyle=layer.fill;
 for(const {text,y} of lines)context.fillText(text,layer.x,y);
}

export function drawCollage(context,layers,backgroundColor=null) {
 context.save();
 context.resetTransform();
 context.globalAlpha=1;
 context.globalCompositeOperation='source-over';
 context.imageSmoothingEnabled=true;
 context.imageSmoothingQuality='high';
 context.clearRect(0,0,context.canvas.width,context.canvas.height);
 if(backgroundColor){
  context.fillStyle=backgroundColor;
  context.fillRect(0,0,context.canvas.width,context.canvas.height);
 }
 for(const layer of layers){
  if(layer.kind==='image'){
   const {x,y,width,height}=layerBounds(context,layer);
   context.drawImage(layer.image,x,y,width,height);
  }else{
   drawText(context,layer);
  }
 }
 context.restore();
}

export function findCollageLayer(context,layers,x,y) {
 for(let index=layers.length-1;index>=0;index--){
  const layer=layers[index];
  const bounds=layerBounds(context,layer);
  if(x>=bounds.x&&x<=bounds.x+bounds.width&&y>=bounds.y&&y<=bounds.y+bounds.height)return layer;
 }
 return null;
}

export function layoutCollageImages(layers,width,height) {
 const images=layers.filter(layer=>layer.kind==='image');
 if(!images.length)return;

 const columns=Math.min(images.length,Math.max(1,Math.ceil(Math.sqrt(images.length*width/height))));
 const rows=Math.ceil(images.length/columns);
 const cellWidth=width/columns,cellHeight=height/rows;
 images.forEach((layer,index)=>{
  const row=Math.floor(index/columns);
  const columnsInRow=Math.min(columns,images.length-row*columns);
  const rowLeft=(width-columnsInRow*cellWidth)/2;
  layer.x=rowLeft+(index%columns+.5)*cellWidth;
  layer.y=(row+.5)*cellHeight;
  layer.width=Math.min(cellWidth,cellHeight*imageAspect(layer.image))*.82;
 });
}
