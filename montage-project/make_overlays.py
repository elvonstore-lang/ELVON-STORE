from PIL import Image, ImageDraw, ImageFont, ImageFilter
import numpy as np
FONT='fonts/Cairo-Black.ttf'
RED=(227,38,43,255); WHITE=(255,255,255,255); BLACK=(8,8,10,255); GREEN=(46,204,113,255)
F=lambda s: ImageFont.truetype(FONT,s)
def text_img(t,size,fill,stroke=0,ar=False,pad=30,glow=None):
    f=F(size); kw=dict(direction='rtl',language='ar') if ar else {}
    tmp=ImageDraw.Draw(Image.new('RGBA',(10,10)))
    bb=tmp.textbbox((0,0),t,font=f,stroke_width=stroke+4,**kw); w=bb[2]-bb[0]+pad*2; h=bb[3]-bb[1]+pad*2
    im=Image.new('RGBA',(w,h),(0,0,0,0)); d=ImageDraw.Draw(im); xy=(pad-bb[0],pad-bb[1])
    if glow:
        g=Image.new('RGBA',(w,h),(0,0,0,0)); ImageDraw.Draw(g).text(xy,t,font=f,fill=glow,stroke_width=stroke+6,stroke_fill=glow,**kw)
        im.alpha_composite(g.filter(ImageFilter.GaussianBlur(14)))
    if stroke:
        d.text((xy[0],xy[1]+6),t,font=f,fill=(0,0,0,150),stroke_width=stroke+4,stroke_fill=(0,0,0,150),**kw)
        d.text(xy,t,font=f,fill=BLACK,stroke_width=stroke+3,stroke_fill=BLACK,**kw)
    d.text(xy,t,font=f,fill=fill,stroke_width=max(0,stroke-6) if fill!=WHITE else 0,stroke_fill=WHITE if fill!=WHITE else None,**kw)
    return im
def save(im,n): im.save(f'overlays/{n}.png')
# ---- titles
save(text_img('ORIGINAL',104,WHITE,stroke=8,glow=(227,38,43,200)),'t_original')
save(text_img('FAKE',114,RED,stroke=8,glow=(227,38,43,230)),'t_fake')
vs=Image.new('RGBA',(100,100),(0,0,0,0)); d=ImageDraw.Draw(vs); d.ellipse((4,4,96,96),fill=RED,outline=WHITE,width=5); d.text((50,54),'VS',font=F(40),fill=WHITE,anchor='mm'); save(vs,'t_vs')
save(text_img('كيفاش تفرق بين',112,WHITE,stroke=9,ar=True,glow=(0,0,0,180)),'t_ar1')
save(text_img('الأصلي والمقلد؟',124,RED,stroke=9,ar=True,glow=(227,38,43,200)),'t_ar2')
save(text_img('الجودة كتبان',120,WHITE,stroke=9,ar=True,glow=(0,0,0,180)),'t_q1')
save(text_img('في التفاصيل',130,RED,stroke=9,ar=True,glow=(227,38,43,200)),'t_q2')
# ---- pills
def pill(text,name,dot=RED,check=False):
    f=F(46); tmp=ImageDraw.Draw(Image.new('RGBA',(10,10))); tw=tmp.textlength(text,font=f); w=int(tw)+190; h=118
    im=Image.new('RGBA',(w,h),(0,0,0,0)); d=ImageDraw.Draw(im)
    sh=Image.new('RGBA',(w,h),(0,0,0,0)); ImageDraw.Draw(sh).rounded_rectangle((4,10,w-4,h-2),h//2,fill=(0,0,0,120)); im.alpha_composite(sh.filter(ImageFilter.GaussianBlur(8)))
    d.rounded_rectangle((0,0,w-1,h-8),(h-8)//2,fill=(10,10,13,235),outline=(255,255,255,60),width=2)
    d.rounded_rectangle((0,0,16,h-8),8,fill=dot)  # accent edge
    d.ellipse((38,29,38+52,29+52),fill=dot)
    if check: d.line((50,55,60,66,78,42),fill=WHITE,width=8,joint='curve')
    else: d.ellipse((54,45,74,65),fill=WHITE)
    d.text((112,(h-8)//2+2),text,font=f,fill=WHITE,anchor='lm'); save(im,name)
pill('TESTEUR DE PUISSANCE','p_tester'); pill('TEST SUR PLACE','p_place'); pill('COMPATIBLE iPHONE','p_iphone')
pill('TEST 1 : FAKE','p_fake',dot=RED); pill('TEST 2 : ORIGINAL','p_orig',dot=GREEN,check=True)
pill('DISPONIBLE EN MAGASIN','p_stock'); pill('LIVRAISON OFFERTE','p_deliv',dot=GREEN,check=True); pill('GARANTIE ELVON','p_guar',dot=GREEN,check=True)
def chip(big,small,name,col):
    fb=F(210); fs=F(48); tmp=ImageDraw.Draw(Image.new('RGBA',(10,10))); w=int(max(tmp.textlength(big,font=fb),tmp.textlength(small,font=fs)))+170; h=380
    im=Image.new('RGBA',(w,h),(0,0,0,0)); d=ImageDraw.Draw(im)
    sh=Image.new('RGBA',(w,h),(0,0,0,0)); ImageDraw.Draw(sh).rounded_rectangle((6,14,w-6,h-4),64,fill=(0,0,0,140)); im.alpha_composite(sh.filter(ImageFilter.GaussianBlur(12)))
    d.rounded_rectangle((0,0,w-1,h-12),64,fill=(10,10,13,238),outline=col,width=7)
    d.text((w//2,150),big,font=fb,fill=col,anchor='mm'); d.text((w//2,h-86),small,font=fs,fill=WHITE,anchor='mm'); save(im,name)
chip('20W','PUISSANCE RÉELLE','c_20w',RED);  chip('100%','ORIGINAL • 20W','c_100',GREEN)
# ---- logo bug
lg=Image.open('overlays/logo_mark_alpha.png').resize((120,120),Image.LANCZOS)
bug=Image.new('RGBA',(520,146),(0,0,0,0)); d=ImageDraw.Draw(bug); d.rounded_rectangle((0,0,430,145),40,fill=(8,8,10,175)); bug.alpha_composite(lg,(14,12)); d=ImageDraw.Draw(bug)
d.text((156,52),'ELVON',font=F(56),fill=WHITE,anchor='lm'); d.text((158,104),'G R O U P E',font=F(32),fill=(255,70,75,255),anchor='lm'); save(bug,'logo_bug')
# ---- end card
E=Image.new('RGBA',(1080,1920),(0,0,0,0)); d=ImageDraw.Draw(E); d.rectangle((0,0,1080,1920),fill=(6,6,8,232))
g=Image.new('RGBA',(1080,1920),(0,0,0,0)); ImageDraw.Draw(g).ellipse((240,560,840,1160),fill=(227,38,43,120)); E.alpha_composite(g.filter(ImageFilter.GaussianBlur(120)))
lg2=Image.open('overlays/logo_mark_alpha.png').resize((420,420),Image.LANCZOS); E.alpha_composite(lg2,(330,560))
d=ImageDraw.Draw(E); d.text((540,1110),'ELVON',font=F(190),fill=WHITE,anchor='mm'); 
d.rectangle((300,1215,780,1275),fill=RED); d.text((540,1247),'G R O U P E',font=F(46),fill=WHITE,anchor='mm')
d.text((540,1400),'Accessoires 100% originaux',font=F(50),fill=(235,235,235,255),anchor='mm'); d.text((540,1470),'Garantie  •  Livraison offerte partout au Maroc',font=F(38),fill=(170,170,175,255),anchor='mm')
save(E,'end_card')
# ---- red cinematic light (soft glows from corners)
W,H=1080,1920; yy,xx=np.mgrid[0:H,0:W]
def glow(cx,cy,r): return np.clip(1-np.hypot(xx-cx,yy-cy)/r,0,1)**2
a=np.clip(glow(0,1920,1300)*0.50+glow(1080,0,1100)*0.34,0,0.55)
rgb=np.zeros((H,W,4),dtype='uint8'); rgb[...,0]=235; rgb[...,1]=30; rgb[...,2]=38; rgb[...,3]=(a*255).astype('uint8'); Image.fromarray(rgb,'RGBA').save('overlays/red_light.png')
print('overlays done')

# ---- price card: card + old price (struck) + new price
import json
card=Image.new('RGBA',(720,440),(0,0,0,0)); sh=Image.new('RGBA',(720,440),(0,0,0,0)); ImageDraw.Draw(sh).rounded_rectangle((8,18,712,432),60,fill=(0,0,0,150)); card.alpha_composite(sh.filter(ImageFilter.GaussianBlur(14)))
d=ImageDraw.Draw(card); d.rounded_rectangle((0,0,719,420),60,fill=(8,8,11,240),outline=RED,width=7)
d.text((360,368),'CHARGEUR ORIGINAL',font=F(46),fill=WHITE,anchor='mm'); save(card,'c_card')
old=text_img('350 DH',84,(185,185,190,255),stroke=0,pad=16); save(old,'c_old')
new=text_img('299',200,RED,stroke=10,glow=(227,38,43,160),pad=24)
dh=text_img('DH',86,WHITE,stroke=6,pad=16)
tot=Image.new('RGBA',(new.width+dh.width-20,new.height),(0,0,0,0)); tot.alpha_composite(new,(0,0)); tot.alpha_composite(dh,(new.width-20,new.height-dh.height-30)); save(tot,'c_299')
json.dump({'old_w':old.width,'old_h':old.height,'new_w':tot.width},open('overlays/meta.json','w')); print('price card',tot.size,old.size)
