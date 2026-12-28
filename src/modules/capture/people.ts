import { fold } from "./polish";
import type { CapturePerson } from "./types";

/** Everyday forms of one name; a member called "Anna" is written "Ania". */
const sameName = [
  "anna ania anka", "katarzyna kasia kaska", "malgorzata gosia malgosia", "agnieszka aga agnieszka", "joanna asia joasia", "magdalena magda",
  "aleksandra ola olka", "aleksander olek alek", "tomasz tomek", "krzysztof krzysiek krzys", "piotr piotrek", "pawel pawelek", "michal michalek",
  "jan janek jas", "stanislaw staszek stas", "jakub kuba", "mateusz mati", "marcin marcinek", "barbara basia", "ewa ewka", "zofia zosia",
  "maria marysia maja", "julia julka", "natalia natalka", "karolina karola", "wojciech wojtek", "grzegorz grzesiek", "andrzej jedrek",
  "lukasz lukaszek", "dorota dorotka", "elzbieta ela", "helena hela", "antoni antek", "franciszek franek", "jozef jozek", "adam adas",
  "szymon szymek", "damian", "monika", "beata", "iga", "hanna hania", "teresa", "jerzy jurek", "slawomir slawek", "miroslaw mirek",
].map((names) => new Set(names.split(" ")));

/** Household members a first name in its basic form points to ("Ania" → Anna Kowalska). */
export function peopleNamed(word: string, people: readonly CapturePerson[]): CapturePerson[] {
  const name = fold(word);
  if (name.length < 2) return [];
  return people.filter((person) => {
    const own = fold(person.name.trim().split(/\s+/)[0] ?? "");
    return own === name || sameName.some((names) => names.has(own) && names.has(name));
  });
}
