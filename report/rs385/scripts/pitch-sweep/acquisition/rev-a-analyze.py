import json, numpy as np
P=[0,15,30,45,60,75,90]; dt=8e-5
def load(p):
    r=json.load(open(f'sweep2/pitch_{p}.json'))['results'][0]
    return np.array(r['t']), {f"{s['nodeId']}.{s['property']}": np.array(s['values'],dtype=float) for s in r['signals']}
def tone(x,f):
    n=len(x); k=np.arange(n); return 2*abs(np.sum((x-x.mean())*np.exp(-2j*np.pi*f*k*dt)))/n
rows=[]
for p in P:
    t,s=load(p); w=s['node_6.angularVelocity']; f1=w.mean()/2/np.pi
    row=dict(pitch=p, omega=w.mean(), f1=f1, speed_std=w.std(),
      sagY=s['node_38.eccentricityY'].mean()*1e6, sagZ=s['node_38.eccentricityZ'].mean()*1e6,
      I_dc=s['node_14.measuredCurrent'].mean(), I_1x=tone(s['node_14.measuredCurrent'],f1), I_2x=tone(s['node_14.measuredCurrent'],2*f1),
      flux_1x=tone(s['node_6.fluxModulation'],f1), gtau_amp=np.abs(s['node_8.gravityTorque']).max(),
      load=s['node_7.loadTorque'].mean())
    for ax in 'XYZ':
        a=s[f'node_12.measuredAcceleration{ax}']; row[f'a{ax}_dc']=a.mean(); row[f'a{ax}_1x']=tone(a,f1)
    for ax in 'YZ':
        F=s[f'node_6.force{ax}']; row[f'F{ax}_dc']=F.mean(); row[f'F{ax}_1x']=tone(F,f1)
    rows.append(row)
json.dump(rows,open('metrics.json','w'),indent=1)
keys=list(rows[0].keys())
for k in keys: print(f"{k:10s}", " ".join(f"{r[k]:10.4g}" for r in rows))
