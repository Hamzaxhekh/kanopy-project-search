export interface ActionState {
  message: string;
  success: boolean;
}
export type FormAction = (
  state: ActionState,
  form: FormData,
) => Promise<ActionState>;
