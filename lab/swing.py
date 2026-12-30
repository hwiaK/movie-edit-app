"""makes the melody of a spoken clip bigger without changing the voice: widens its own ups and downs and adds a rise/fall per phrase"""
import sys,numpy as np,soundfile as sf,pyworld as w
from scipy.ndimage import median_filter,gaussian_filter1d
from concurrent.futures import ProcessPoolExecutor as X
D='/home/user/movie-edit-app/lab/'
B=['out5/j_aiden-11','out5/j_aiden-22','out5/j_ryan-22','out5/j_foreign2_m-11','out5/j_villain_m-11','out5/j_pitch_m-22','out5/j_comic_f-33','out5/j_kidshow_m-33']
def go(b):
    y,sr=sf.read(D+b+'.flac'); y=y.astype(np.float64)
    f,t=w.harvest(y,sr,f0_floor=60,f0_ceil=750,frame_period=5); sp=w.cheaptrick(y,f,t,sr); ap=w.d4c(y,f,t,sr)
    v=f>0; s=np.full(len(f),np.nan); s[v]=12*np.log2(f[v]/100); idx=np.arange(len(f)); s=np.interp(idx,idx[v],s[v]); s=median_filter(s,15); med=np.median(s[v])
    # phrases: split where the voice rests 100 ms or more
    r=[];i0=None;last=None
    for i in idx[v]:
        if i0 is None: i0=i
        elif i-last>20: r.append((i0,last)); i0=i
        last=i
    r.append((i0,last)); out=[]
    for tag,k,a in(('x2',1.4,3.0),('x3',1.8,5.5)):
        add=np.zeros(len(f))
        for n,(p,q) in enumerate(r): add[p:q+1]=np.linspace(-a,a,q-p+1)*(1 if n%2==0 else -1)
        add=gaussian_filter1d(add,8); g=np.where(v,np.clip(100*2**((med+(s-med)*k+add)/12),65,750),0.)
        z=w.synthesize(g,sp,ap,sr,frame_period=5); z*=.89/max(.89,np.abs(z).max())
        n=b.split('/')[1]+tag; sf.write(f'/home/user/swing/{n}.flac',z,sr)
        q=lambda x:np.percentile(x,90)-np.percentile(x,10); L=12*np.log2(g[v]/100); out.append((n,'range before',round(q(s[v]),1),'after',round(q(L),1),'clipped',round(float(np.mean((g[v]<=65)|(g[v]>=750))),3)))
    return out
if __name__=='__main__':
    with X(4) as e:
        for o in e.map(go,B):
            for l in o: print(*l)
