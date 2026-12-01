import { ToolError } from '#errors/tool-error'

/** A page these tools cannot read: an empty list in its place would claim nothing was found. */
export class UnreadableError extends ToolError {
  override name = 'UnreadableError'
  constructor(options?: ErrorOptions) {
    super(
      'the answer is not one these tools can read; the open data API may have changed it',
      options,
    )
  }
}
