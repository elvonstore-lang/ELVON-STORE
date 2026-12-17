import numpy as np, wave
SR=44100; rng=np.random.default_rng(11)
def wr(n,x):
    x=x/np.abs(x).max()*0.92; x=np.stack([x,x],1); w=wave.open(n,'wb'); w.setnchannels(2); w.setsampwidth(2); w.setframerate(SR); w.writeframes((x*32767).astype('<i2').tobytes()); w.close()
t=np.arange(int(1.3*SR))/SR
ding=sum(a*np.sin(2*np.pi*f*t)*np.exp(-t*d) for f,a,d in ((1318.5,1,3.2),(1975.5,0.5,4.5),(2637,0.25,6),(3951,0.1,9)))*np.minimum(1,t/0.003)
wr('audio/ding.wav',ding)
n=int(0.28*SR); tt=np.arange(n)/SR; x=np.diff(rng.standard_normal(n+1)); 
f=np.fft.rfft(x); fr=np.fft.rfftfreq(n,1/SR); f*=1/(1+np.exp(-(fr-2500)/400)); x=np.fft.irfft(f,n)
wr('audio/swipe.wav',x*np.sin(np.pi*np.linspace(0,1,n))**1.5)
