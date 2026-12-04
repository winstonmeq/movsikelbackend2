import assert from 'node:assert/strict';
import { RoadGraph, type GraphData, RoutingError } from '../lib/routing';
const nodes: [number,number][] = [[7,125],[7,125.001],[7.001,125.001],[7.001,125],[7.002,125.002]];
function graph(edges: GraphData['edges'], restrictions: GraphData['restrictions'] = []) {
 return new RoadGraph({metadata:{version:1,source:'test',bounds:{minLat:6,maxLat:8,minLng:124,maxLng:126}},nodes,edges,restrictions});
}
const p=(i:number)=>({lat:nodes[i][0],lng:nodes[i][1]});
const road=graph([[0,1,110,1],[1,0,110,1],[1,2,111,2],[2,1,111,2],[0,3,111,3],[3,2,300,4]]);
assert.equal(road.route(p(0),p(2)).distanceMeters,221);
assert.deepEqual(road.route(p(0),p(2)).coordinates,[nodes[0],nodes[1],nodes[2]]);
assert.equal(road.route({lat:7,lng:125.00025},{lat:7,lng:125.00075}).distanceMeters,55);
assert.equal(road.route(p(0),p(0)).distanceMeters,0);
assert.throws(()=>road.route(p(0),p(4)),RoutingError);
assert.throws(()=>road.route(p(0),{lat:20,lng:125}),RoutingError);
const oneWay=graph([[0,1,110,1]]);
assert.throws(()=>oneWay.route(p(1),p(0)),/No connected/);
assert.equal(oneWay.route({lat:7,lng:125.00025},{lat:7,lng:125.00075}).distanceMeters,55);
assert.throws(()=>oneWay.route({lat:7,lng:125.00075},{lat:7,lng:125.00025}),/No connected/);
const noTurn=graph([[0,1,110,1],[1,2,111,2],[0,3,111,3],[3,2,300,4]],[[1,1,[2],'no_left_turn']]);
assert.equal(noTurn.route(p(0),p(2)).distanceMeters,411);
const onlyTurn=graph([[0,1,110,1],[1,2,111,2],[1,3,20,3],[3,2,20,4]],[[1,1,[2],'only_straight_on']]);
assert.equal(onlyTurn.route(p(0),p(2)).distanceMeters,221);
// Two intersecting geometries without a shared OSM node must stay disconnected.
const crossing=graph([[0,2,150,1],[3,1,150,2]]);
assert.throws(()=>crossing.route(p(0),p(1)),/No connected/);
console.log('PASS: weighted shortest path, geometry, partial edges, same-point, one-way, restrictions, disconnected crossings, and coverage');

assert.deepEqual(await road.routeAsync(p(0),p(2)),road.route(p(0),p(2)));
assert.deepEqual(await noTurn.routeAsync(p(0),p(2)),noTurn.route(p(0),p(2)));
await assert.rejects(()=>oneWay.routeAsync(p(1),p(0)),/No connected/);
console.log('PASS: async search preserves distances, geometry, restrictions and one-way rejection');
