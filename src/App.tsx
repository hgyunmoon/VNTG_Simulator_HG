import React from 'react';
import { AppShell } from './components/AppShell';
import { AsIsContractView, ItsmsSRView } from './components/views/AsIsViews';
import {
  ActivityCostingView,
  CostPoolValidationView,
  DirectCostView,
  IndirectAllocationView,
} from './components/views/CostingViews';
import { HomeOverviewView } from './components/views/HomeOverviewView';
import {
  ActivityMasterView,
  CompanyMasterView,
  CostElementMasterView,
  SystemMasterView,
} from './components/views/MasterViews';
import { ItsmBeforeAfterMasterView, ProjectMasterView } from './components/views/BenefitMasterViews';
import {
  ChangeHistoryView,
  PricingStatementReportView,
  ServiceCatalogReportView,
  ServiceCostReportView,
} from './components/views/ReportViews';
import {
  ActivityServiceMappingView,
  AdditionalServiceView,
  BaseServiceView,
  ServiceScopeMatrixView,
  SLALevelView,
  SpecializedServiceView,
} from './components/views/ServiceViews';
import {
  AsIsToBeComparisonView,
  PricingSimulationView,
  ScenarioComparisonView,
  SimulationParametersView,
  SimulationScopingView,
} from './components/views/SimulationViews';
import { AiBenefitSimulationView } from './components/views/AiBenefitSimulationView';
import { SimulatorProvider, useSimulator } from './context/SimulatorContext';

const ActiveWorkspaceView: React.FC = () => {
  const { activeMenu } = useSimulator();

  switch (activeMenu) {
    case 'HOME':
      return <HomeOverviewView />;
    case '01.01':
      return <CompanyMasterView />;
    case '01.02':
      return <SystemMasterView />;
    case '01.03':
      return <ActivityMasterView />;
    case '01.04':
      return <CostElementMasterView />;
    case '01.05':
      return <ProjectMasterView />;
    case '01.06':
      return <ItsmBeforeAfterMasterView />;
    case '02.01':
      return <AsIsContractView />;
    case '02.02':
      return <ItsmsSRView />;
    case '03.01':
      return <DirectCostView />;
    case '03.02':
      return <IndirectAllocationView />;
    case '03.03':
      return <ActivityCostingView />;
    case '03.04':
      return <CostPoolValidationView />;
    case '04.01':
      return <BaseServiceView />;
    case '04.02':
      return <SLALevelView />;
    case '04.03':
      return <SpecializedServiceView />;
    case '04.04':
      return <AdditionalServiceView />;
    case '04.05':
      return <ActivityServiceMappingView />;
    case '04.06':
      return <ServiceScopeMatrixView />;
    case '05.01':
      return <SimulationScopingView />;
    case '05.02':
      return <SimulationParametersView />;
    case '05.03':
      return <PricingSimulationView />;
    case '05.04':
      return <AsIsToBeComparisonView />;
    case '05.05':
      return <ScenarioComparisonView />;
    case '05.06':
      return <AiBenefitSimulationView />;
    case '06.01':
      return <PricingStatementReportView />;
    case '06.02':
      return <ServiceCostReportView />;
    case '06.03':
      return <ServiceCatalogReportView />;
    case '06.04':
      return <ChangeHistoryView />;
    default:
      return <HomeOverviewView />;
  }
};

export default function App() {
  return (
    <SimulatorProvider>
      <AppShell>
        <ActiveWorkspaceView />
      </AppShell>
    </SimulatorProvider>
  );
}
