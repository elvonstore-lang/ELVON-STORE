import subprocess
from timeline import *
files={'impact':'audio/impact.wav','whoosh':'audio/whoosh.wav','pop':'audio/pop.wav','tick':'audio/tick.wav','ding':'audio/ding.wav','swipe':'audio/swipe.wav'}
ins=['-i','source/original_elvon_video.mp4','-i','audio/music.wav']+sum([['-i',p] for p in files.values()],[])
idx={k:2+i for i,k in enumerate(files)}
g=[]
g.append("[0:a]aresample=44100,highpass=f=85,afftdn=nr=14:nf=-38:tn=1,equalizer=f=220:t=q:w=1:g=-2.5,equalizer=f=3200:t=q:w=1.1:g=3.5,equalizer=f=9000:t=h:w=0.7:g=1.5,acompressor=threshold=0.09:ratio=3.2:attack=6:release=120:makeup=2.5,aformat=channel_layouts=stereo,asplit=2[vA][vB]")
g.append("[1:a]volume=0.62,aformat=channel_layouts=stereo[mu]")
g.append("[mu][vB]sidechaincompress=threshold=0.025:ratio=8:attack=12:release=450:makeup=1[md]")
use={}
for f,t,gn in SFX: use.setdefault(f,[]).append((t,gn))
lab=[]
for f,evs in use.items():
    n=len(evs); g.append(f"[{idx[f]}:a]aformat=channel_layouts=stereo"+(f",asplit={n}"+''.join(f'[{f}s{i}]' for i in range(n)) if n>1 else f"[{f}s0]"))
    for i,(t,gn) in enumerate(evs):
        ms=int(t*1000); g.append(f"[{f}s{i}]volume={gn},adelay={ms}|{ms}[{f}e{i}]"); lab.append(f"[{f}e{i}]")
g.append("[vA]"+"[md]"+''.join(lab)+f"amix=inputs={2+len(lab)}:normalize=0:duration=first,loudnorm=I=-14:TP=-1.5:LRA=9,alimiter=limit=0.95[out]")
open('audio/audio_graph.txt','w').write(';\n'.join(g))
subprocess.run(['ffmpeg','-v','error','-y']+ins+['-filter_complex_script','audio/audio_graph.txt','-map','[out]','-t',str(DUR),'-ar','44100','-c:a','pcm_s16le','audio/final_mix.wav'],check=True)
print('audio mix done')
