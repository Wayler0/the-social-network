import { describe, expect, it } from 'vitest';
import { searchProgrammes, type Programme } from './community';
import { continuingYears, validateProfile, type ProfileInput } from './profile';

const list: Programme[] = [
  { name: 'Bachelor of Science (Computer Science)', level: 'bachelor', years: 4 },
  { name: 'Bachelor of Science (Applied Computer Science)', level: 'bachelor', years: 4 },
  { name: 'Bachelor of Commerce', level: 'bachelor', years: 4 },
  { name: 'Diploma in Computer Science', level: 'diploma', years: 2 },
  { name: 'Certificate in Accounting', level: 'certificate', years: 1 },
];
const names = (typed: string) => searchProgrammes(list, typed).map((p) => p.name);

describe('searchProgrammes', () => {
  it('finds the course however classmates typed it (18 Dec meeting)', () => {
    for (const typed of ['Comp Sci', 'BSc. Computer Science', 'Bsc Computer Science', 'computer science']) {
      expect(names(typed), typed).toContain('Bachelor of Science (Computer Science)');
    }
    expect(names('bsc comp sci')).not.toContain('Diploma in Computer Science');
    expect(names('dip comp')).toEqual(['Diploma in Computer Science']);
    expect(names('bcom')).toEqual(['Bachelor of Commerce']);
    expect(names('')).toHaveLength(list.length);
    expect(names('zoology')).toEqual([]);
  });
});

describe('course list in the profile rules', () => {
  const base: ProfileInput = { name: 'Wanjiru M.', memberType: 'continuing', course: 'Bachelor of Science (Computer Science)', yearOfStudy: 3, graduationYear: null, memberNumber: '', isUnder18: false };
  it('takes only a listed course, and a year the course runs', () => {
    expect(validateProfile(base, new Date(), null, list)).toEqual({});
    expect(validateProfile({ ...base, course: 'Comp Sci' }, new Date(), null, list).course).toBe('Choose your course from the list.');
    expect(validateProfile({ ...base, yearOfStudy: 5 }, new Date(), null, list)).toHaveProperty('yearOfStudy');
    expect(validateProfile({ ...base, course: 'Diploma in Computer Science', yearOfStudy: 3 }, new Date(), null, list)).toHaveProperty('yearOfStudy');
    expect(validateProfile({ ...base, course: 'Certificate in Accounting', yearOfStudy: 2 }, new Date(), null, list).yearOfStudy)
      .toBe('This course runs for 1 year, so choose Fresher.');
  });
  it('offers continuing students Year 2 up to the last year of their course', () => {
    expect(continuingYears('Bachelor of Science (Computer Science)', list)).toEqual([2, 3, 4]);
    expect(continuingYears('Diploma in Computer Science', list)).toEqual([2]);
    expect(continuingYears('Certificate in Accounting', list)).toEqual([]);
  });
});
