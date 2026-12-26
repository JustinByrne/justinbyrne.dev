import { Routes } from '@angular/router';
import { EnergyCost } from './energy-cost/energy-cost';
import { ZaGuesser } from './pokemon/za-guesser/pokemon';
import { ToolsHome } from './tools-home/tools-home';

export const toolsRoutes: Routes = [
    {
        path: '',
        component: ToolsHome,
    },
    {
        path: 'energy-cost',
        component: EnergyCost,
    },
    {
        path: 'pokemon-za-guesser',
        component: ZaGuesser,
    },
];
