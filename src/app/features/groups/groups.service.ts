import { Injectable, inject, signal } from '@angular/core';
import {
  DeleteGroupResult,
  GroupDeletionSummary,
  GroupListItem,
  GroupNotFoundError,
  GroupsStorageService,
} from '../../core/persistence';
import { nowIso } from '../../core/utils/date.utils';
import { generateId } from '../../core/utils/id.utils';
import { normalizeWhitespace } from '../../core/utils/normalize.utils';
import { Group } from '../../models';

export interface GroupFormValue {
  name: string;
  academicYear: string;
}

function compareGroupItems(a: GroupListItem, b: GroupListItem): number {
  const yearDiff = b.group.academicYear.localeCompare(a.group.academicYear, 'es', {
    sensitivity: 'base',
    numeric: true,
  });
  if (yearDiff !== 0) {
    return yearDiff;
  }
  return a.group.name.localeCompare(b.group.name, 'es', {
    sensitivity: 'base',
    numeric: true,
  });
}

@Injectable({ providedIn: 'root' })
export class GroupsService {
  private readonly groupsStorage = inject(GroupsStorageService);

  readonly items = signal<GroupListItem[]>([]);
  readonly loading = signal(false);
  readonly error = signal<string | null>(null);

  async loadGroups(): Promise<void> {
    this.loading.set(true);
    this.error.set(null);
    try {
      const loaded = await this.groupsStorage.getAllWithCounts();
      this.items.set([...loaded].sort(compareGroupItems));
    } catch {
      this.error.set('No se pudieron cargar los grupos desde el almacenamiento local.');
    } finally {
      this.loading.set(false);
    }
  }

  async createGroup(input: GroupFormValue): Promise<Group> {
    const validated = this.validateInput(input);
    const timestamp = nowIso();

    const group: Group = {
      id: generateId(),
      name: validated.name,
      academicYear: validated.academicYear,
      createdAt: timestamp,
      updatedAt: timestamp,
    };

    await this.groupsStorage.create(group);

    this.items.update((current) =>
      [...current, { group, studentCount: 0, taskCount: 0 }].sort(compareGroupItems),
    );

    return group;
  }

  async updateGroup(groupId: string, input: GroupFormValue): Promise<Group> {
    const validated = this.validateInput(input);
    const existing = await this.groupsStorage.getById(groupId);
    if (!existing) {
      throw new GroupNotFoundError(groupId);
    }

    const updated: Group = {
      ...existing,
      name: validated.name,
      academicYear: validated.academicYear,
      updatedAt: nowIso(),
    };

    await this.groupsStorage.update(updated);

    this.items.update((current) => {
      const existsInState = current.some((item) => item.group.id === groupId);
      const next = existsInState
        ? current.map((item) =>
            item.group.id === groupId ? { ...item, group: updated } : item,
          )
        : [...current, { group: updated, studentCount: 0, taskCount: 0 }];
      return next.sort(compareGroupItems);
    });

    return updated;
  }

  getDeletionSummary(groupId: string): Promise<GroupDeletionSummary> {
    return this.groupsStorage.getDeletionSummary(groupId);
  }

  async deleteGroup(groupId: string): Promise<DeleteGroupResult> {
    const result = await this.groupsStorage.deleteIfUnreferenced(groupId);

    if (result.deleted || result.reason === 'not-found') {
      this.items.update((current) => current.filter((item) => item.group.id !== groupId));
    }

    return result;
  }

  private validateInput(input: GroupFormValue): GroupFormValue {
    const name = normalizeWhitespace(input.name);
    const academicYear = normalizeWhitespace(input.academicYear);

    if (!name) {
      throw new Error('El nombre del grupo es obligatorio.');
    }
    if (!academicYear) {
      throw new Error('El curso académico es obligatorio.');
    }

    return { name, academicYear };
  }
}
