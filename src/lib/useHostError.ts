import { router } from 'expo-router';
import { useCallback, useState } from 'react';

import { Unpaired } from './api';
import { useSession } from './session';

/**
 * One rule for host errors: a computer that no longer accepts this phone is
 * removed and the phone goes back to its computers (or to pairing); anything
 * else is shown where it happened and retried by the next poll.
 */
export function useHostError() {
  const { computer, computers, forget } = useSession();
  const [error, setError] = useState('');

  const fail = useCallback(
    async (err: unknown) => {
      if (err instanceof Unpaired && computer) {
        await forget(computer.id);
        const others = computers.length > 1;
        router.replace({ pathname: others ? '/settings' : '/pair', params: { reason: err.message } });
        return;
      }
      setError(err instanceof Error ? err.message : String(err));
    },
    [computer, computers, forget],
  );

  const clear = useCallback(() => setError(''), []);
  return { error, fail, clear };
}
