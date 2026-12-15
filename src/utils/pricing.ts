import type {CommercialConfig, PlanTier} from '../types/radio';
export type {PlanTier};

export interface PlanQuote {
  devices: number;
  tier: PlanTier;
  forcedEnterprise: boolean;
  planName: string;
  monthlyPrice: number;
  unitAverage: number;
}

export function formatBRL(value: number): string {
  return value.toLocaleString('pt-BR', {
    style: 'currency',
    currency: 'BRL',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

export function calculatePlanQuote(
  requestedDevices: number,
  requestedTier: PlanTier,
  commercial: Pick<
    CommercialConfig,
    | 'minDevices'
    | 'familyMaxDevices'
    | 'familyBasePrice'
    | 'familyExtraPrice'
    | 'enterprisePerDevicePrice'
  >
): PlanQuote {
  const minDev = Math.max(2, commercial.minDevices || 2);
  const famMax = Math.max(minDev, Math.min(5, commercial.familyMaxDevices || 5));
  const devices = Math.max(minDev, Math.min(100, Math.round(Number(requestedDevices) || minDev)));

  // Anti-fraud hard rule: above 5 devices (famMax), NEVER allow Familiar plan
  const forcedEnterprise = devices > famMax;
  const tier: PlanTier = forcedEnterprise ? 'enterprise' : requestedTier;

  let monthlyPrice: number;
  if (tier === 'family') {
    const base = Number(commercial.familyBasePrice) > 0 ? Number(commercial.familyBasePrice) : 29.9;
    const extra = Number(commercial.familyExtraPrice) >= 0 ? Number(commercial.familyExtraPrice) : 10;
    monthlyPrice = base + Math.max(0, devices - 2) * extra;
  } else {
    const perDev =
      Number(commercial.enterprisePerDevicePrice) > 0
        ? Number(commercial.enterprisePerDevicePrice)
        : 16.9;
    monthlyPrice = devices * perDev;
  }

  monthlyPrice = Math.round(monthlyPrice * 100) / 100;
  const unitAverage = Math.round((monthlyPrice / devices) * 100) / 100;

  const planName =
    tier === 'family'
      ? `Plano Familiar (${devices} aparelhos)`
      : `Plano Empresa (${devices} aparelhos)`;

  return {
    devices,
    tier,
    forcedEnterprise,
    planName,
    monthlyPrice,
    unitAverage,
  };
}
