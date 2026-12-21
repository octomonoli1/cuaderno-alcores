import { Injectable, inject } from '@angular/core';
import { EvaluableTask, EvaluationType } from '../../models';
import { DatabaseService } from './database.service';
import { STORES, TASK_INDEXES } from './db-schema';

@Injectable({ providedIn: 'root' })
export class TasksStorageService {
  private readonly db = inject(DatabaseService);

  getAll(): Promise<EvaluableTask[]> {
    return this.db.getAll<EvaluableTask>(STORES.tasks);
  }

  getById(id: string): Promise<EvaluableTask | undefined> {
    return this.db.getById<EvaluableTask>(STORES.tasks, id);
  }

  create(task: EvaluableTask): Promise<void> {
    return this.db.add(STORES.tasks, task);
  }

  update(task: EvaluableTask): Promise<void> {
    return this.db.put(STORES.tasks, task);
  }

  delete(id: string): Promise<void> {
    return this.db.delete(STORES.tasks, id);
  }

  getByGroupId(groupId: string): Promise<EvaluableTask[]> {
    return this.db.getAllByIndex<EvaluableTask>(STORES.tasks, TASK_INDEXES.groupId, groupId);
  }

  getByModule(module: string): Promise<EvaluableTask[]> {
    return this.db.getAllByIndex<EvaluableTask>(STORES.tasks, TASK_INDEXES.module, module);
  }

  getByEvaluationType(evaluationType: EvaluationType): Promise<EvaluableTask[]> {
    return this.db.getAllByIndex<EvaluableTask>(
      STORES.tasks,
      TASK_INDEXES.evaluationType,
      evaluationType,
    );
  }
}
