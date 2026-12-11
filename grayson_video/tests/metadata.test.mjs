import test from 'node:test';
import assert from 'node:assert/strict';
import { createExportMetadata, verifyExportMetadata } from '../src/metadata.js';

test('each export gets a different UUID and title with a real export time',()=>{
  const before=Date.now(),a=createExportMetadata(),b=createExportMetadata();
  assert.notEqual(a.export_id,b.export_id);assert.notEqual(a.title,b.title);
  assert.match(a.export_id,/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  assert.ok(Date.parse(a.creation_time)>=before&&Date.parse(a.creation_time)<=Date.now());
});

test('verification refuses missing metadata or stale stream timestamps',()=>{
  const expected=createExportMetadata();
  const actual={format:{...expected},video:{creation_time:new Date(Math.floor(Date.parse(expected.creation_time)/1000)*1000).toISOString(),handler_name:`Grayson0x0 Video ${expected.export_id}`}};
  verifyExportMetadata(expected,actual,false);
  assert.throws(()=>verifyExportMetadata(expected,{...actual,format:{...actual.format,export_id:'old'}},false));
  assert.throws(()=>verifyExportMetadata(expected,{...actual,video:{...actual.video,creation_time:'2001-01-01T00:00:00Z'}},false));
});
