import type { AutomationApi, BulkOutcome, BulkRequest, RiskOrderOutcome, RiskOrderRequest } from '../../shared/automation';
import { trackTrade } from './session';

declare global {
  interface Window {
    automation: AutomationApi;
  }
}

export const automation = window.automation;

export function placeRiskOrder(label: string, request: RiskOrderRequest): Promise<RiskOrderOutcome> {
  return trackTrade(label, {}, () => automation.request('manager.risk', request),
    (outcome) => outcome.results.length > 0 && outcome.results.every((result) => result.isSuccess),
    (outcome) => outcome.results.find((result) => !result.isSuccess)?.comment ?? `${outcome.results.length} order${outcome.results.length === 1 ? '' : 's'} done`);
}

export function runBulkTrades(label: string, request: BulkRequest): Promise<BulkOutcome[]> {
  return trackTrade(label, { position: request.ticket }, () => automation.request('manager.bulk', request),
    (outcomes) => outcomes.every((outcome) => outcome.result.isSuccess),
    (outcomes) => outcomes.find((outcome) => !outcome.result.isSuccess)?.result.comment ?? `${outcomes.length} order${outcomes.length === 1 ? '' : 's'} done`);
}

export const accountLabel = (accountId: string) => accountId.split('|').pop() ?? accountId;
