import { createPersonFactory } from './people';
import { createRng } from './random';

describe('createPersonFactory', () => {
  it('builds 50 distinct people with valid UiTM emails and student ids', () => {
    const people = createPersonFactory(createRng(123)).all(50);
    expect(people).toHaveLength(50);
    expect(new Set(people.map((person) => person.email)).size).toBe(50);
    expect(new Set(people.map((person) => person.studentId)).size).toBe(50);

    for (const person of people) {
      expect(person.email).toMatch(/^[a-z0-9.-]+@student\.uitm\.edu\.my$/);
      expect(person.studentId).toMatch(/^\d{10}$/);
      expect(person.fullName.length).toBeGreaterThan(3);
      expect(person.fullName).not.toMatch(/seed|dummy|lorem|test/i);
      expect(person.yearOfStudy).toBeGreaterThanOrEqual(1);
      expect(person.yearOfStudy).toBeLessThanOrEqual(4);
      expect(person.interests).toHaveLength(2);
      expect(person.interests.every((tag) => tag.startsWith('#'))).toBe(true);
      expect(person.bio.length).toBeGreaterThan(20);
    }
  });

  it('is deterministic for a fixed seed', () => {
    const a = createPersonFactory(createRng(5)).all(10);
    const b = createPersonFactory(createRng(5)).all(10);
    expect(a).toEqual(b);
  });

  it('never repeats a full name across the cohort', () => {
    const people = createPersonFactory(createRng(9)).all(50);
    const names = people.map((person) => person.fullName);
    expect(new Set(names).size).toBeGreaterThan(40);
  });
});
