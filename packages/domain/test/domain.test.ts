import { describe, expect, it } from 'vitest';
import { attenuation, collidesWithWall, snapPoint } from '../src/index';

describe('grid snapping',()=>{
  it('snaps to square cell centers rather than vertices',()=>expect(snapPoint({x:74,y:110},'square',48)).toEqual({x:72,y:120}));
  it.each(['hex-pointy','hex-flat'] as const)('snaps %s to finite centers',(grid)=>{const p=snapPoint({x:121,y:177},grid,48);expect(Number.isFinite(p.x)&&Number.isFinite(p.y)).toBe(true)});
  it('keeps continuous movement without grid',()=>expect(snapPoint({x:74.5,y:110.25},'none',48)).toEqual({x:74.5,y:110.25}));
});
describe('collision',()=>{const wall={a:{x:10,y:0},b:{x:10,y:20}};it('blocks crossing the full path',()=>expect(collidesWithWall({x:0,y:10},{x:20,y:10},wall,1)).toBe(true));it('allows a path around the wall',()=>expect(collidesWithWall({x:0,y:30},{x:20,y:30},wall,2)).toBe(false));it('accounts for token radius',()=>expect(collidesWithWall({x:0,y:10},{x:7,y:10},wall,3)).toBe(true))});
describe('voice attenuation',()=>{it('is full nearby and silent at range',()=>{expect(attenuation(2,3,18)).toBe(1);expect(attenuation(18,3,18)).toBe(0);expect(attenuation(10.5,3,18)).toBe(.5)})});
