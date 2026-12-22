/** Remarks about a whole statement. They also go into the Excel file. */
export const NOT_THE_DIFFERENCE = 'The entries do not add up to the difference between the opening and closing balance.'

export const NOT_THE_TOTALS = 'The entries do not add up to the totals that the statement prints as spent and paid.'

export const skippedNote = (count: number) =>
    `${count} dated ${count === 1 ? 'line has' : 'lines have'} no amount and ${count === 1 ? 'was' : 'were'} left out.`

export const NO_DATE = 'The date could not be read.'
export const IN_OR_OUT = 'The statement does not say whether this is money in or out. Check the column.'
