import { useState } from 'react'
import { Button, Card, Col, DatePicker, Flex, Row, Typography, message } from 'antd'
import { DownloadOutlined, FileTextOutlined, PieChartOutlined, TableOutlined } from '@ant-design/icons'
import dayjs from 'dayjs'
import { downloadFile, getErrorMessage } from '../api'
import PageHeader from '../components/PageHeader'

const { RangePicker } = DatePicker

function Reports() {
  const [range, setRange] = useState<[dayjs.Dayjs, dayjs.Dayjs]>([dayjs().startOf('month'), dayjs()])
  const [year, setYear] = useState(dayjs())
  const [busy, setBusy] = useState<string | null>(null)

  const download = async (key: string, path: string, params: Record<string, string | number>, name: string) => {
    setBusy(key)
    try {
      await downloadFile(path, params, name)
    } catch (err) {
      message.error(getErrorMessage(err))
    } finally {
      setBusy(null)
    }
  }
  const from = range[0].format('YYYY-MM-DD')
  const to = range[1].format('YYYY-MM-DD')

  const reports = [
    {
      key: 'tx',
      icon: <TableOutlined />,
      title: 'Transactions',
      text: 'Every transaction in the period with category, original currency, exchange rate and base amount. Amounts are signed so the column sums to your net.',
      control: <RangePicker allowClear={false} value={range} onChange={(v) => v?.[0] && v[1] && setRange([v[0], v[1]])} />,
      run: () => download('tx', '/reports/transactions.csv', { from, to }, 'transactions.csv'),
    },
    {
      key: 'cat',
      icon: <PieChartOutlined />,
      title: 'Category breakdown',
      text: 'Totals, transaction counts and share per category for income and expenses.',
      control: <RangePicker allowClear={false} value={range} onChange={(v) => v?.[0] && v[1] && setRange([v[0], v[1]])} />,
      run: () => download('cat', '/reports/categories.csv', { from, to }, 'categories.csv'),
    },
    {
      key: 'sum',
      icon: <FileTextOutlined />,
      title: 'Monthly summary',
      text: 'Income, expenses, net and saving rate for each month of the year, plus a yearly total.',
      control: <DatePicker picker="year" allowClear={false} value={year} onChange={(v) => v && setYear(v)} />,
      run: () => download('sum', '/reports/monthly-summary.csv', { year: year.year() }, 'monthly_summary.csv'),
    },
  ]

  return (
    <>
      <PageHeader title="Reports" subtitle="Download CSV files for spreadsheets, taxes or your accountant." />
      <Row gutter={[16, 16]}>
        {reports.map((r) => (
          <Col xs={24} lg={8} key={r.key}>
            <Card style={{ height: '100%' }}>
              <Flex vertical gap={12} style={{ height: '100%' }}>
                <Typography.Title level={5} style={{ margin: 0 }}>
                  {r.icon} {r.title}
                </Typography.Title>
                <Typography.Text type="secondary" style={{ flex: 1 }}>{r.text}</Typography.Text>
                {r.control}
                <Button type="primary" icon={<DownloadOutlined />} loading={busy === r.key} onClick={r.run}>
                  Download CSV
                </Button>
              </Flex>
            </Card>
          </Col>
        ))}
      </Row>
    </>
  )
}

export default Reports
