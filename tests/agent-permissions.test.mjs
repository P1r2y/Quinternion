import test from 'node:test';
import assert from 'node:assert/strict';
import {allowedOps,permissions,permits,checkAccess} from '../Shared/agent-permissions.js';

const policy=(scope='book',mode='review')=>({scope,mode,rights:permissions()});

test('permissions are per conversation and cannot extend the context or mode',()=>{
  assert.deepEqual(allowedOps(policy('book','ask')),[]);
  assert.deepEqual(allowedOps(policy('none')),['open']);
  assert.deepEqual(allowedOps(policy('selection')),['selection','open']);
  assert.equal(allowedOps(policy('near')).includes('find'),false);
  const first=policy(),second=policy();
  first.rights.text=false;first.rights.open=false;
  assert.equal(permits(first,{op:'append'}),false);
  assert.equal(permits(first,{op:'open'}),false);
  assert.equal(permits(second,{op:'append'}),true);
  assert.equal(permits(first,{op:'settings'}),false);
});

test('partial rights reject a whole batch and cannot be bypassed by a generic update or link',()=>{
  const p=policy('book','auto');
  const actions=[{op:'append',text:'A'},{op:'update',kind:'people'}];
  checkAccess(p,actions);
  p.rights.people=false;
  assert.throws(()=>checkAccess(p,actions),/agent.permission/);
  for(const [kind,targetKind] of [['people','story'],['queue','people'],['__proto__','story']]){
    assert.equal(permits(p,{op:'link',kind,targetKind}),false);
  }
  assert.equal(permits(p,{op:'update',kind:'story'}),true);
  p.rights.find=false;
  assert.equal(permits(p,{op:'find'}),false);
});