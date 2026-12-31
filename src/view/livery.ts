import {Texture} from 'pixi.js'

// Reuse the original sprite's fabric folds. Only saturated blue cloth is team-coloured.
// Keys are the small set of shared textures, not buildings or maps.
const variants=new WeakMap<Texture,Map<number,Texture>>()
export function cloth(base:Texture,color:number){
  let palette=variants.get(base)
  if(!palette){palette=new Map();variants.set(base,palette)}
  const known=palette.get(color)
  if(known)return known
  const c=document.createElement('canvas')
  const {x,y,width,height}=base.frame
  c.width=width;c.height=height
  const ctx=c.getContext('2d')!
  ctx.drawImage(base.source.resource as CanvasImageSource,x,y,width,height,0,0,width,height)
  const pixels=ctx.getImageData(0,0,width,height)
  const data=pixels.data, rgb=[color>>16,(color>>8)&255,color&255]
  for(let i=0;i<data.length;i+=4){
    const r=data[i],g=data[i+1],b=data[i+2]
    if(!data[i+3]||b-r<24||b-g<12)continue
    const grey=Math.min(r,g)*.48
    for(let k=0;k<3;k++)data[i+k]=grey+rgb[k]*(b-grey)/218
  }
  ctx.putImageData(pixels,0,0)
  const tex=Texture.from(c)
  tex.source.autoGenerateMipmaps=true
  tex.source.mipmapFilter='linear'
  palette.set(color,tex)
  return tex
}
