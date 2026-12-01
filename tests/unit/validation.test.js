import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  normalizeNumberInput, parseAmount, parseRate, parsePercent, parseISODate, parseDateRange, ValidationError,
} from '../../shared/validation.js';

test('normaliza formatos brasileiros e internacionais', () => {
  assert.equal(normalizeNumberInput('1.234,56'), '1234.56');
  assert.equal(normalizeNumberInput('1234,56'), '1234.56');
  assert.equal(normalizeNumberInput('1,234.56'), '1234.56');
  assert.equal(normalizeNumberInput('1234.56'), '1234.56');
  assert.equal(normalizeNumberInput('R$ 10'), '10');
  assert.equal(normalizeNumberInput('US$ 5,5'), '5.5');
  assert.equal(normalizeNumberInput('1.234.567'), '1234567');
  assert.equal(normalizeNumberInput(',5'), '0.5');
  assert.equal(normalizeNumberInput('007'), '7');
});

test('rejeita formatos ambíguos ou inválidos', () => {
  for (const bad of ['', 'abc', '1,2,3', '12.34.5', '1..2', '1.23,4.5', '--5', '5e3']) {
    assert.equal(normalizeNumberInput(bad), null, bad);
  }
});

test('valores monetários: "1.500" é mil e quinhentos', () => {
  assert.equal(parseAmount('1.500').toFixed(), '1500');
  assert.equal(parseAmount('1.5').toFixed(), '1.5');
  assert.equal(parseAmount('0.500').toFixed(), '0.5');
});

test('cotação: "5.123" é decimal', () => {
  assert.equal(parseRate('5.123').toFixed(), '5.123');
  assert.equal(parseRate('5,4321').toFixed(), '5.4321');
});

test('limites e mensagens', () => {
  assert.throws(() => parseAmount('0'), { name: 'ValidationError', message: /maior que zero/ });
  assert.throws(() => parseAmount('-5'), ValidationError);
  assert.throws(() => parseAmount('10,123'), /2 casas/);
  assert.throws(() => parseAmount(''), /obrigatório/);
  assert.throws(() => parseRate('0.1'), /mínimo/);
  assert.throws(() => parseRate('80'), /máximo/);
  assert.throws(() => parsePercent('150', 'x', 'IOF'), /máximo/);
  assert.equal(parsePercent('', 'x').toFixed(), '0');
});

test('datas', () => {
  assert.equal(parseISODate('2026-02-28'), '2026-02-28');
  assert.throws(() => parseISODate('2026-02-30'), /data válida/);
  assert.throws(() => parseISODate('30/11/2026'), /formato/);
  assert.deepEqual(parseDateRange('2026-01-01', '2026-02-01'), { start: '2026-01-01', end: '2026-02-01' });
  assert.throws(() => parseDateRange('2026-02-01', '2026-01-01'), /anterior/);
  assert.throws(() => parseDateRange('1990-01-01', '1991-01-01'), /1994/);
  assert.throws(() => parseDateRange('2010-01-01', '2026-01-01'), /10 anos/);
  assert.throws(() => parseDateRange('2027-01-01', '2027-01-02', '2026-11-30'), /futuro/);
});
