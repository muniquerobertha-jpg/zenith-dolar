import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Decimal, D } from '../../shared/decimal.js';

test('soma sem erro de ponto flutuante', () => {
  assert.equal(D('0.1').add('0.2').toFixed(), '0.3');
  assert.equal(D(0.1).add(0.2).toFixed(), '0.3');
});

test('multiplicação e divisão com arredondamento half-up', () => {
  assert.equal(D('100').mul('5.4321').toFixed(2), '543.21');
  assert.equal(D('1').div('3').toFixed(4), '0.3333');
  assert.equal(D('2').div('3').toFixed(4), '0.6667');
  assert.equal(D('1.005').round(2).toFixed(2), '1.01');
  assert.equal(D('-1.005').round(2).toFixed(2), '-1.01');
  assert.equal(D('2.675').toFixed(2), '2.68'); // em float daria 2.67
});

test('percentual', () => {
  assert.equal(D('1000').pct('3.5').toFixed(2), '35.00');
});

test('comparações, mínimos e máximos', () => {
  assert.ok(D('5.1').gt('5.09'));
  assert.ok(D('5.1').eq('5.10000'));
  assert.equal(Decimal.max('1', '3', '2').toFixed(), '3');
  assert.equal(Decimal.min('1', '3', '0.5').toFixed(), '0.5');
  assert.equal(Decimal.sum(['0.1', '0.1', '0.1']).toFixed(), '0.3');
});

test('rejeita entradas inválidas', () => {
  assert.throws(() => D('abc'), RangeError);
  assert.throws(() => D('1,5'), RangeError);
  assert.throws(() => D(NaN), RangeError);
  assert.throws(() => D('1').div('0'), RangeError);
});

test('valores grandes mantêm precisão', () => {
  assert.equal(D('999999999.99').mul('5.7654').toFixed(2), '5765399999.94');
});

test('toFixed preenche casas e trata zero negativo', () => {
  assert.equal(D('5').toFixed(4), '5.0000');
  assert.equal(D('-0.001').toFixed(2), '0.00');
});
