import { router } from 'expo-router';
import { useCallback, useState } from 'react';

import { Unpaired } from './api';
import { useSession } from './session';

/**
 * One rule for host errors: a revoked or wrong pairing code sends the phone
 * back to pairing; anything else is shown where it happened and retried by
 * the next poll.
 */
export function useHostError() {
  const { unpair } = useSession();
  const [error, setError] = useState('');

  const fail = useCallback(
    async (err: unknown) => {
      if (err instanceof Unpaired) {
        await unpair();
        router.replace({ pathname: '/pair', params: { reason: err.message } });
        return;
      }
      setError(err instanceof Error ? err.message : String(err));
    },
    [unpair],
  );

  const clear = useCallback(() => setError(''), []);
  return { error, fail, clear };
}
