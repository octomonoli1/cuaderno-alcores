import { Pipe, PipeTransform } from '@angular/core';
import { DEFAULT_NULL_SCORE_LABEL, formatScore } from '../../core/utils/number.utils';

@Pipe({
  name: 'scoreFormat',
})
export class ScoreFormatPipe implements PipeTransform {
  transform(value: number | null | undefined, nullLabel: string = DEFAULT_NULL_SCORE_LABEL): string {
    return formatScore(value ?? null, nullLabel);
  }
}
