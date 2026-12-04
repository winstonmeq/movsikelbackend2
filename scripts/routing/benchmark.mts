import { getRoadGraph, meters } from '../../lib/routing';
const start=performance.now();const graph=await getRoadGraph();
console.log(JSON.stringify({loadMs:Math.round(performance.now()-start),heapMB:Math.round(process.memoryUsage().heapUsed/1048576),nodes:graph.data.nodes.length,edges:graph.data.edges.length}));
const samples=[
 [{lat:7.008,lng:125.09},{lat:7.04,lng:125.10}],
 [{lat:7.01,lng:125.09},{lat:7.02,lng:125.12}],
 [{lat:7.02,lng:125.09},{lat:6.99,lng:125.06}],
];
for(const [a,b] of samples){
 const start=performance.now();
 try {const r=graph.route(a,b);const geometry=r.coordinates.slice(1).reduce((sum,p,i)=>sum+meters({lat:r.coordinates[i][0],lng:r.coordinates[i][1]},{lat:p[0],lng:p[1]}),0);
 console.log(JSON.stringify({a,b,ms:Math.round(performance.now()-start),distance:r.distanceMeters,geometry:Math.round(geometry),points:r.coordinates.length,snap:[r.originSnapMeters,r.destinationSnapMeters]}));}
 catch(e){console.log(JSON.stringify({a,b,ms:Math.round(performance.now()-start),error:e.message}));}
}

let ok=0, disconnected=0, busy=0, maxMs=0;
for(let i=0;i<30;i++) {
 const [lat,lng]=graph.data.nodes[(i*5279+4000)%graph.data.nodes.length];
 const started=performance.now();
 try { await graph.routeAsync({lat:7.008,lng:125.09},{lat,lng}); ok++; }
 catch(error) { if(error instanceof Error && error.message.includes('busy')) busy++; else disconnected++; }
 maxMs=Math.max(maxMs,performance.now()-started);
}
console.log(JSON.stringify({wideAreaSamples:30,ok,disconnected,busy,maxMs:Math.round(maxMs)}));
