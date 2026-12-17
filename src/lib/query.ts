import { focusManager, QueryClient } from '@tanstack/react-query';
import { AppState } from 'react-native';

export const queryClient = new QueryClient({ defaultOptions: { queries: { retry: 1 } } });

AppState.addEventListener('change', (s) => focusManager.setFocused(s === 'active'));
