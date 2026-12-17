import subprocess, sys, os
from timeline import *
SRC='source/original_elvon_video.mp4'; OUT=sys.argv[1] if len(sys.argv)>1 else 'ELVON_GROUPE_ad_1080x1920.mp4'
W,H=1080,1920
nseg=20; bounds=[DUR*i/nseg for i in range(nseg+1)]
zk=[1.14 if i%2==0 else 1.25 for i in range(nseg+1)]; zk[0]=1.15
inputs=['-i',SRC]
fl=[]
# ---------- base: smooth cinematic push/pull + drift, no frames removed
seg_lab=''
for i in range(nseg):
    s,e=bounds[i],bounds[i+1]; d=e-s; z0,z1=zk[i],zk[i+1]; dr=26*(1 if i%2==0 else -1)
    u=f"(t/{d:.4f})"; sm=f"({u}*{u}*(3-2*{u}))"; Z=f"({z0}+({z1}-{z0})*{sm})"
    last = (i==nseg-1)
    trim=f"trim=start={s:.4f}:end={e:.4f}" if not last else f"trim=start={s:.4f}"
    fl.append(f"[0:v]{trim},setpts=PTS-STARTPTS,fps=30,hqdn3d=1.6:1.6:3:3,scale=w='trunc({W}*{Z}/2)*2':h=-2:eval=frame:flags=lanczos,crop={W}:{H}:x='(iw-{W})/2+{dr}*({u}-0.5)':y='0.7*(ih-{H})',setsar=1[b{i}]")
    seg_lab+=f'[b{i}]'
fl.append(f"{seg_lab}concat=n={nseg}:v=1:a=0[bc]")
# ---------- grade
fl.append("[bc]eq=contrast=1.10:saturation=1.20:gamma=0.97:brightness=0.005,curves=all='0/0 0.22/0.17 0.5/0.52 0.78/0.84 1/1',colorbalance=rs=0.05:gs=-0.01:bs=-0.03:rm=0.02:bm=-0.02:rh=0.02:bh=-0.02,unsharp=7:7:0.9:5:5:0.0,vignette=PI/4.6,noise=alls=5:allf=t[g]")
inputs+=['-loop','1','-framerate','30','-t',f'{DUR+1}','-i','overlays/red_light.png']
fl.append("[1:v]format=rgba,colorchannelmixer=aa=0.6[rl]")
fl.append(f"[g][rl]overlay=0:0:format=auto,format=yuv420p[g2]")
cur='g2'; k=2
def eob(u): return f"(1+2.70158*pow({u}-1,3)+1.70158*pow({u}-1,2))"
for (name,T,E_,kind,cx,cy) in OVERLAYS:
    D=E_-T
    inputs+=['-loop','1','-framerate','30','-t',f'{DUR+1}','-i',f'overlays/{name}.png']
    ch=f"[{k}:v]format=rgba"
    if kind=='pop':
        ch+=f",scale=w='iw*(0.35+0.65*{eob('clip(t/0.42,0,1)')})':h=-1:eval=frame"
    ch+=f",fade=t=in:st=0:d=0.18:alpha=1,fade=t=out:st={D-0.28:.3f}:d=0.28:alpha=1,setpts=PTS+{T:.3f}/TB[o{k}]"
    fl.append(ch)
    u=f"clip((t-{T:.3f})/0.5,0,1)"
    if name=='logo_bug': xx,yy='50','228'
    elif kind=='slideL': xx=f"{cx}-w/2-620*(1-{eob(u)})"; yy=f"{cy}-h/2"
    elif kind=='slideR': xx=f"{cx}-w/2+620*(1-{eob(u)})"; yy=f"{cy}-h/2"
    elif kind=='drop':  xx=f"{cx}-w/2"; yy=f"{cy}-h/2-150*pow(1-clip((t-{T:.3f})/0.5,0,1),3)"
    elif kind=='pop':   xx=f"{cx}-w/2"; yy=f"{cy}-h/2"
    else: xx,yy=f"{cx}-w/2",f"{cy}-h/2"
    fl.append(f"[{cur}][o{k}]overlay=x='{xx}':y='{yy}':enable='between(t,{T:.3f},{E_+0.05:.3f})':eof_action=pass:format=auto[ov{k}]")
    cur=f'ov{k}'; k+=1
import json; meta=json.load(open('overlays/meta.json'))
# underline sweep under ORIGINAL (typography accent)
fl.append(f"[{cur}]drawbox=x=140:y=538:w='min(420,420*(t-2.40)/0.45)':h=8:color=0xE3262B@0.95:t=fill:enable='between(t,2.40,5.0)'[ul]"); cur='ul'
sw=meta['old_w']-40
fl.append(f"[{cur}]drawbox=x={370-sw//2}:y=1286:w='min({sw},{sw}*(t-72.12)/0.28)':h=9:color=0xE3262B:t=fill:enable='between(t,72.12,75.65)'[st]"); cur='st'
# subtle flash transitions
chain=''
for t in FLASH:
    chain+=f",drawbox=x=0:y=0:w=iw:h=ih:color=white@0.30:t=fill:enable='between(t,{t-0.02:.3f},{t+0.09:.3f})',drawbox=x=0:y=0:w=iw:h=ih:color=0xE3262B@0.16:t=fill:enable='between(t,{t+0.09:.3f},{t+0.22:.3f})'"
fl.append(f"[{cur}]null{chain}[fx]"); cur='fx'
# end card
inputs+=['-loop','1','-framerate','30','-t',f'{DUR+1}','-i','overlays/end_card.png']
fl.append(f"[{k}:v]format=rgba,fade=t=in:st=0:d=0.55:alpha=1,setpts=PTS+{END_CARD:.3f}/TB[ec]")
fl.append(f"[{cur}][ec]overlay=0:0:eof_action=pass:format=auto:enable='gte(t,{END_CARD:.3f})'[vout]")
k+=1
inputs+=['-i','audio/final_mix.wav']; aidx=k
open('video_graph.txt','w').write(';\n'.join(fl))
cmd=['ffmpeg','-v','error','-stats','-y']+inputs+['-filter_complex_script','video_graph.txt','-map','[vout]','-map',f'{aidx}:a',
 '-af','apad','-c:v','libx264','-profile:v','high','-preset','slow','-crf','17','-maxrate','7M','-bufsize','14M','-pix_fmt','yuv420p','-r','30',
 '-c:a','aac','-b:a','256k','-movflags','+faststart','-t',os.environ.get('TESTD',f'{DUR:.3f}'),OUT]
subprocess.run(cmd,check=True)
