import {
  createContext,
  Dispatch,
  FC,
  SetStateAction,
  useEffect,
  useState,
} from 'react'

export type NestableDropdownContextType = {
  selected: string | null
  setSelected: Dispatch<SetStateAction<string | null>>
  menuId: string
}

export const NestableDropdownContext = createContext<
  NestableDropdownContextType | undefined
>(undefined)

export const NestableDropdownContextProvider: FC<
  React.PropsWithChildren<{ id: string; open?: boolean }>
> = ({ id, open, children }) => {
  const [selected, setSelected] = useState<string | null>(null)

  useEffect(() => {
    return () => {
      // unset selection on unmount
      setSelected(null)
    }
  }, [])

  // A menu that stays in the page while it is closed says so, or it would open
  // the next time with its side menu still open
  useEffect(() => {
    if (open === false) setSelected(null)
  }, [open])

  return (
    <NestableDropdownContext.Provider
      value={{ selected, setSelected, menuId: id }}
    >
      {children}
    </NestableDropdownContext.Provider>
  )
}
