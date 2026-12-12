import { instrumentKey } from './symbol-match';

export const isBlockedOpeningSymbol = (symbol: string) => symbol.toUpperCase().includes('XAU') && instrumentKey(symbol) !== 'XAUUSD';
