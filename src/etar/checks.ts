import { ArgumentError } from '#errors/argument-error'

/**
 * One tool's arguments, checked against what it lists: a client does not hold a call to the schema, and a query
 * nobody could mean would otherwise be sent to the API.
 */
export class Checks {
  private readonly tool: string

  constructor(tool: string) {
    this.tool = tool
  }

  /** A string argument, trimmed, or "" where it is left out. */
  text(name: string, value: unknown): string {
    if (value === undefined || value === null) return ''
    if (typeof value !== 'string') throw this.misshapen(`${name} must be a string`)
    return value.trim()
  }

  /** A boolean argument, false where it is left out. */
  yes(name: string, value: unknown): boolean {
    if (value === undefined || value === null) return false
    if (typeof value !== 'boolean') throw this.misshapen(`${name} must be true or false`)
    return value
  }

  /** A whole number from 1 to most, or null where it is left out. */
  upTo(name: string, value: unknown, most: number): number | null {
    if (value === undefined || value === null) return null
    if (typeof value !== 'number' || !Number.isSafeInteger(value)) {
      throw this.misshapen(`${name} must be a whole number`)
    }
    if (value < 1 || value > most) throw new ArgumentError(`${name} must be 1 to ${most}`)
    return value
  }

  /** One of a closed set's names, or null where it is left out. */
  oneOf<Name extends string>(name: string, value: unknown, set: Record<Name, string>): Name | null {
    const asked = this.text(name, value)
    if (asked === '') return null
    if (!Object.hasOwn(set, asked)) {
      throw new ArgumentError(`${name} must be one of ${Object.keys(set).join(', ')}`)
    }
    return asked as Name
  }

  /** A day as YYYY-MM-DD, a real one, or null where it is left out. */
  day(name: string, value: unknown): string | null {
    const asked = this.text(name, value)
    if (asked === '') return null
    const parsed = new Date(`${asked}T00:00:00Z`)
    if (!/^\d{4}-\d{2}-\d{2}$/.test(asked) || Number.isNaN(parsed.getTime())) {
      throw new ArgumentError(`${name} must be a day as YYYY-MM-DD, such as 2026-11-27`)
    }
    if (parsed.toISOString().slice(0, 10) !== asked) {
      throw new ArgumentError(`${name} must be a day that exists, such as 2026-11-27`)
    }
    return asked
  }

  /** An argument that is not the type the tool lists: said as the call's shape being wrong. */
  private misshapen(problem: string): ArgumentError {
    return new ArgumentError(`the arguments are not the shape ${this.tool} takes: ${problem}`)
  }
}

/** The day it is in Vilnius at a moment, as YYYY-MM-DD: the register's days are Lithuania's. */
export function vilniusDay(at: Date): string {
  return new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Vilnius' }).format(at)
}
