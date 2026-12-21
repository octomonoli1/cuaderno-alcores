import { Injectable, inject } from '@angular/core';
import { Group } from '../../models';
import { DatabaseService } from './database.service';
import { GROUP_INDEXES, STORES } from './db-schema';

@Injectable({ providedIn: 'root' })
export class GroupsStorageService {
  private readonly db = inject(DatabaseService);

  getAll(): Promise<Group[]> {
    return this.db.getAll<Group>(STORES.groups);
  }

  getById(id: string): Promise<Group | undefined> {
    return this.db.getById<Group>(STORES.groups, id);
  }

  create(group: Group): Promise<void> {
    return this.db.add(STORES.groups, group);
  }

  update(group: Group): Promise<void> {
    return this.db.put(STORES.groups, group);
  }

  delete(id: string): Promise<void> {
    return this.db.delete(STORES.groups, id);
  }

  getByAcademicYear(academicYear: string): Promise<Group[]> {
    return this.db.getAllByIndex<Group>(STORES.groups, GROUP_INDEXES.academicYear, academicYear);
  }

  getByName(name: string): Promise<Group[]> {
    return this.db.getAllByIndex<Group>(STORES.groups, GROUP_INDEXES.name, name);
  }
}
