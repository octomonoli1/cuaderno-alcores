import { Routes } from '@angular/router';

export const routes: Routes = [
  {
    path: '',
    pathMatch: 'full',
    redirectTo: 'grupos',
  },
  {
    path: 'grupos',
    loadComponent: () =>
      import('./features/groups/groups-page/groups-page').then((m) => m.GroupsPage),
  },
  {
    path: 'grupos/:groupId/alumnos',
    loadComponent: () =>
      import('./features/students/students-page/students-page').then((m) => m.StudentsPage),
  },
  {
    path: 'tareas',
    loadComponent: () =>
      import('./features/tasks/tasks-page/tasks-page').then((m) => m.TasksPage),
  },
  {
    path: '**',
    redirectTo: 'grupos',
  },
];
