import { quotaManager, estimateTokens, CircuitBreaker, ModelCascadeRouter } from '../src/lib/quota-gateway.ts';

// If running in Node without localStorage, mock it
if (typeof globalThis.localStorage === 'undefined') {
  const store = new Map();
  globalThis.localStorage = {
    getItem: (k) => store.get(k) || null,
    setItem: (k, v) => store.set(k, String(v)),
    removeItem: (k) => store.delete(k),
  };
}

console.log('Testing Quota Gateway & Rate Limiting...');

// 1. Test Estimate
const sampleText = "You are Laava, a screen companion. Here is some code context.";
const tokens = estimateTokens(sampleText);
console.log(`Estimated tokens for sample text: ${tokens}`);
if (tokens <= 0) throw new Error("Token estimation failed");

// 2. Test Admit
const status1 = quotaManager.admit(tokens, 500);
console.log('Admit 1:', status1);
if (!status1.admitted) throw new Error("Request 1 should be admitted");

const status2 = quotaManager.admit(tokens, 500);
console.log('Admit 2:', status2);
if (!status2.admitted) throw new Error("Request 2 should be admitted");

// 3. Test Concurrency Lock (Max concurrency = 2)
const status3 = quotaManager.admit(tokens, 500);
console.log('Admit 3 (Concurrency limit check):', status3);
if (status3.admitted || status3.reason !== 'CONCURRENCY_LOCKED') {
  throw new Error("Request 3 should be blocked by CONCURRENCY_LOCKED");
}

// 4. Test Reconcile & Refund
console.log('Reconciling Request 1...');
quotaManager.reconcile(tokens + 500, 50, tokens); // Generated only 50 tokens instead of 500

// Now concurrency should free up
const status4 = quotaManager.admit(tokens, 500);
console.log('Admit 4 after reconcile:', status4);
if (!status4.admitted) throw new Error("Request 4 should be admitted after reconcile released slot");

// Clean up
quotaManager.reconcile(tokens + 500, 100, tokens);
quotaManager.reconcile(tokens + 500, 100, tokens);

// 5. Test Circuit Breaker
const cb = new CircuitBreaker();
console.log('Initial CB canExecute:', cb.canExecute());
cb.recordFailure();
cb.recordFailure();
cb.recordFailure();
console.log('After 3 failures CB canExecute:', cb.canExecute());
if (cb.canExecute()) throw new Error("Circuit breaker should be open after 3 failures");

// 6. Test Model Cascade Router
const router = new ModelCascadeRouter();
const candidate1 = router.resolveCandidateModel('auto');
console.log('Default candidate:', candidate1);
router.getBreaker('auto').recordFailure();
router.getBreaker('auto').recordFailure();
router.getBreaker('auto').recordFailure();
const candidate2 = router.resolveCandidateModel('auto');
console.log('Fell back candidate when auto is tripped:', candidate2);
if (candidate2 === 'auto') throw new Error("Should have cascaded away from tripped auto model");

console.log('All Quota Gateway and Rate Limiting tests PASSED!');
