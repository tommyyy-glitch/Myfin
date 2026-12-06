import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import test from 'node:test';

const html=fs.readFileSync(new URL('../index.html',import.meta.url),'utf8');
const start=html.indexOf('function suggestedWalletIcon(');
const end=html.indexOf('\nasync function walletPresetRaster(',start);
const context=vm.createContext({});
vm.runInContext(html.slice(start,end),context);

test('Mox and credit-card sim names select the correct brand without matching unrelated SIM labels',()=>{
  assert.equal(context.suggestedWalletIcon({label:'Mox',kind:'credit'}),'mox');
  assert.equal(context.suggestedWalletIcon({label:'Mox credit card',kind:'credit'}),'mox');
  assert.equal(context.suggestedWalletIcon({label:'SIM',kind:'credit'}),'sim-world');
  assert.equal(context.suggestedWalletIcon({label:'sim world',kind:'credit'}),'sim-world');
  assert.equal(context.suggestedWalletIcon({label:'SIM',kind:'ewallet'}),'digital-wallet');
  assert.equal(context.suggestedWalletIcon({label:'simulator',kind:'credit'}),'credit-card');
});
