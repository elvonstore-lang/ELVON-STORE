import numpy as np, wave
SR=44100; rng=np.random.default_rng(7)
BPM=100; BEAT=60/BPM; DUR=96.0; N=int(DUR*SR)
def fftf(x,lo=None,hi=None,slope=0.15):
    X=np.fft.rfft(x); f=np.fft.rfftfreq(len(x),1/SR); g=np.ones_like(f)
    if lo: g*=1/(1+np.exp(-(f-lo)/(lo*slope)))
    if hi: g*=1/(1+np.exp((f-hi)/(hi*slope)))
    return np.fft.irfft(X*g,len(x))
def put(buf,x,t,gain=1.0):
    i=int(t*SR)
    if i>=len(buf): return
    j=min(len(buf),i+len(x)); buf[i:j]+=x[:j-i]*gain
def t_(d): return np.arange(int(d*SR))/SR
def kick():
    t=t_(0.45); f=45+110*np.exp(-t*28); ph=2*np.pi*np.cumsum(f)/SR
    return np.sin(ph)*np.exp(-t*7.5)+0.25*np.exp(-t*90)*rng.standard_normal(len(t))
def clap():
    t=t_(0.35); n=rng.standard_normal(len(t)); n=fftf(n,1200,7000)
    e=sum(np.exp(-np.clip(t-o,0,None)*45)*(t>=o) for o in (0,0.012,0.024))*0.5+np.exp(-t*14)*0.6
    return n*e*0.8
def hat(o=False):
    d=0.25 if o else 0.07; t=t_(d); n=np.diff(rng.standard_normal(len(t)+1)); return n*np.exp(-t*(18 if o else 70))*0.5
def saw(f,n): t=np.arange(n)/SR; return 2*((t*f)%1)-1
def pad(freqs,d):
    n=int(d*SR); x=np.zeros(n)
    for f in freqs:
        for det in (-0.006,0,0.006): x+=saw(f*(1+det),n)
    x=fftf(x,None,1400); a=np.minimum(1,np.arange(n)/(0.4*SR))*np.minimum(1,(n-np.arange(n))/(0.3*SR))
    return x*a/ (len(freqs)*3)
def bass(f,d):
    n=int(d*SR); t=np.arange(n)/SR; x=np.sin(2*np.pi*f*t)+0.35*np.sin(4*np.pi*f*t)+0.2*np.tanh(3*np.sin(2*np.pi*f*t))
    return x*np.minimum(1,t/0.01)*np.exp(-t*1.6)
def pluck(f,d=0.35):
    t=t_(d); x=np.sin(2*np.pi*f*t)+0.4*np.sin(4*np.pi*f*t)+0.2*saw(f,len(t)); x=fftf(x,None,5000); return x*np.exp(-t*9)*np.minimum(1,t/0.004)
def riser(d,hi0=300,hi1=9000):
    n=int(d*SR); x=rng.standard_normal(n); out=np.zeros(n); k=24
    seg=n//k
    for i in range(k):
        c=hi0*(hi1/hi0)**(i/(k-1)); s=x[i*seg:(i+1)*seg+ (n-k*seg if i==k-1 else 0)]
        out[i*seg:i*seg+len(s)]=fftf(s,c*0.6,c*1.6,0.3) if len(s)>100 else s
    env=(np.arange(n)/n)**2.2; return out*env*2.2
def impact(d=2.2):
    t=t_(d); f=38+70*np.exp(-t*9); ph=2*np.pi*np.cumsum(f)/SR
    x=np.sin(ph)*np.exp(-t*2.1)*1.0
    n=fftf(rng.standard_normal(len(t)),60,2500)*np.exp(-t*5)*0.45
    metal=sum(np.sin(2*np.pi*fr*t)*np.exp(-t*(4+i)) for i,fr in enumerate((220,331,497,743)))*0.06
    return np.tanh(1.4*(x+n+metal))*0.9
def whoosh(d=0.9):
    n=int(d*SR); x=rng.standard_normal(n); t=np.arange(n)/n
    out=np.zeros(n); k=30; seg=n//k
    for i in range(k):
        c=400*(7000/400)**(np.sin(np.pi*(i/(k-1))*0.5+0.0)); s=x[i*seg:(i+1)*seg]
        out[i*seg:i*seg+len(s)]=fftf(s,c*0.5,c*1.5,0.3)
    env=np.sin(np.pi*np.clip(t,0,1))**2.5; return out*env*2.5
def pop(): 
    t=t_(0.18); f=700+900*np.exp(-t*40); ph=2*np.pi*np.cumsum(f)/SR; return np.sin(ph)*np.exp(-t*28)*0.8
def tick():
    t=t_(0.06); return np.diff(rng.standard_normal(len(t)+1))*np.exp(-t*90)*0.6

def wr(name,x,stereo=None):
    x=np.asarray(x); 
    if x.ndim==1: x=np.stack([x,x],1)
    x=x/max(1e-9,np.abs(x).max())*0.92; y=(x*32767).astype('<i2')
    w=wave.open(name,'wb'); w.setnchannels(2); w.setsampwidth(2); w.setframerate(SR); w.writeframes(y.tobytes()); w.close()

# ---------- SFX
wr('audio/impact.wav',impact()); wr('audio/whoosh.wav',whoosh()); wr('audio/pop.wav',pop()); wr('audio/tick.wav',tick()); wr('audio/riser.wav',riser(3.0))

# ---------- MUSIC
L=np.zeros(N); Rr=np.zeros(N)
chords=[(220.0,261.63,329.63),(174.61,220.0,261.63),(261.63,329.63,392.0),(196.0,246.94,293.66)]
roots=[55.0,43.65,65.41,49.0]
bar=BEAT*4; nb=int(DUR/bar)
pad_b=np.zeros(N); bass_b=np.zeros(N); perc=np.zeros(N); lead=np.zeros(N); kick_env=np.ones(N)
kk=kick(); cp=clap(); h=hat(); ho=hat(True)
arp_notes=[0,1,2,1,2,1,0,1]
for b in range(nb):
    t0=b*bar; c=b%4
    inten = 0 if b<2 else (1 if b<8 else (2 if b<30 else 3))
    if b>=nb-3 and b<nb: inten=1  # breakdown before ending
    put(pad_b,pad(chords[c],bar+0.4),t0,0.55)
    if inten>=1:
        for s in range(4): put(bass_b,bass(roots[c],BEAT*0.95),t0+s*BEAT,0.8)
    if inten>=1:
        for s in range(4):
            put(perc,kk,t0+s*BEAT,0.95)
            i0=int((t0+s*BEAT)*SR); 
            seg=np.arange(min(int(BEAT*SR),N-i0)); 
            if len(seg)>0: kick_env[i0:i0+len(seg)]=np.minimum(kick_env[i0:i0+len(seg)],0.35+0.65*(1-np.exp(-seg/SR*9)))
    if inten>=2:
        for s in (1,3): put(perc,cp,t0+s*BEAT,0.55)
        for s in range(8): put(perc,h,t0+s*BEAT/2+BEAT/4,0.5)
        for s in range(8): put(perc,h,t0+s*BEAT/2,0.3)
        put(perc,ho,t0+BEAT*3.5,0.45)
    if inten>=2 or (inten==1 and b>=4):
        for s in range(8):
            f=chords[c][arp_notes[s]]*2; put(lead,pluck(f),t0+s*BEAT/2,0.35)
    if inten==3 and b%8==7: # fill
        for s in range(8): put(perc,h,t0+bar-BEAT+s*BEAT/8,0.45)
# build + end structure
put(perc,riser(bar*2),(nb-2)*bar-1.0,0.5) if False else None
music=(pad_b+bass_b*1.1)*kick_env+perc*0.9+lead
music=fftf(music,35,16000)
# intro hit, risers, final impact (end card at ~90.4s)
imp=impact(); 
put(music,imp,0.0,0.9); put(music,riser(3.2),87.2,0.5); put(music,imp,90.4,1.0)
fade=np.ones(N); i=int(94.5*SR); fade[i:]=np.linspace(1,0,N-i)
music=music*fade
music=np.tanh(music*1.1)
# stereo: widen pad/lead with tiny delay
d=int(0.012*SR); Ls=music.copy(); Rs=np.roll(music,d)*0.97; Rs[:d]=0
wr('audio/music.wav',np.stack([Ls,Rs],1)); print('ok')
