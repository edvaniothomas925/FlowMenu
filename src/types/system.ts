import type {
  CommercialPlanSpec,
  DatabaseProbe,
  HealthReport,
  SchemaModelSummary,
} from '../shared/health.ts';

export interface HealthApiResponse extends HealthReport {
  summary: {
    overallReady: boolean;
    headline: string;
    nextAction: string;
  };
}

export interface DbHealthApiResponse {
  checkedAt: string;
  database: DatabaseProbe;
  summary: {
    overallReady: boolean;
    headline: string;
    nextAction: string;
  };
}

export interface ArchitectureMetaResponse {
  product: string;
  company: string;
  market: string;
  currency: string;
  currentPhase: number;
  stack: {
    frontend: string[];
    backend: string[];
    database: string[];
  };
  models: SchemaModelSummary[];
  plans: CommercialPlanSpec[];
  roadmap: Array<{
    phase: number;
    title: string;
    status: 'in_progress' | 'pending' | 'completed';
  }>;
}
